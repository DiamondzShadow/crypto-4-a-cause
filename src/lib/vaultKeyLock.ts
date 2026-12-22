// Locking a vault's 12 words so a charity doesn't have to type them, without Crypto 4 A Cause ever being able to read
// them (it already holds the platform key, so an openable copy would let it move the charity's Bitcoin).
//
// - Passkey: a WebAuthn passkey's PRF output (only that passkey, after Face ID / fingerprint / PIN, can produce it)
//   becomes an AES-GCM key through HKDF; the server stores the ciphertext.
// - Invite: a fresh random AES key locks the words for a backup person; the key rides in the link's #fragment, which
//   browsers never send to a server.
// - Backup file: a password-locked JSON file the charity keeps itself (PBKDF2-SHA256, 600,000 rounds).
const te = new TextEncoder(), td = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;
const rand = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export const b64u = (b: ArrayBuffer | Uint8Array) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = ""; for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const unb64u = (s: string): Bytes => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export type LockedKey = { id: string; label: string; salt: string; iv: string; ct: string };

const HKDF_INFO = te.encode("c4c bitcoin vault words v1");
async function aesFromSecret(secret: Bytes, salt: Bytes) {
  const base = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: HKDF_INFO }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(key: CryptoKey, words: string) {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, te.encode(words));
  return { iv: b64u(iv), ct: b64u(ct) };
}
async function open(key: CryptoKey, iv: string, ct: string) {
  try {
    return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, key, unb64u(ct)));
  } catch {
    throw new Error("That key couldn't be unlocked. It may belong to a different passkey or be damaged.");
  }
}

/** Whether this browser can lock words to a passkey. `undefined` means "probably": we only learn for sure on use. */
export async function passkeyLockSupport(): Promise<boolean | undefined> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials?.create) return false;
  const pkc = PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> };
  const caps = await pkc.getClientCapabilities?.().catch(() => null);
  if (caps && typeof caps["extension:prf"] === "boolean") return caps["extension:prf"];
  return undefined;
}

export class PasskeyLockUnsupported extends Error {
  constructor() { super("This browser or passkey can't lock your key. Use your 12 words, or try a current Chrome, Edge or Safari."); }
}

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };
function prfOf(cred: PublicKeyCredential): Bytes | null {
  const r = (cred.getClientExtensionResults() as PrfResults).prf?.results?.first;
  return r ? new Uint8Array(r) : null;
}

/** Asks one of `keys`' passkeys for its PRF output on its salt. Returns which key answered. */
async function evaluate(keys: { id: string; salt: string }[]) {
  const evalByCredential: Record<string, { first: Uint8Array }> = {};
  for (const k of keys) evalByCredential[k.id] = { first: unb64u(k.salt) };
  const cred = (await navigator.credentials.get({
    publicKey: {
      challenge: rand(32), userVerification: "required", timeout: 120_000,
      allowCredentials: keys.map((k) => ({ type: "public-key" as const, id: unb64u(k.id) })),
      extensions: { prf: { evalByCredential } } as unknown as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was chosen.");
  const id = b64u(cred.rawId);
  const out = prfOf(cred);
  if (!out) throw new PasskeyLockUnsupported();
  return { id, out };
}

/** Makes a new passkey on this device and locks `words` to it. */
export async function lockWithNewPasskey(words: string, who: { name: string; displayName: string }, label: string): Promise<LockedKey> {
  if ((await passkeyLockSupport()) === false) throw new PasskeyLockUnsupported();
  const salt = rand(32);
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Crypto 4 A Cause" },
      user: { id: rand(16), name: who.name.slice(0, 64) || "Bitcoin vault", displayName: `${who.displayName.slice(0, 48) || "Bitcoin vault"} · Bitcoin vault` },
      challenge: rand(32),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      timeout: 120_000,
      extensions: { prf: { eval: { first: salt } } } as unknown as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("The passkey wasn't created.");
  const id = b64u(cred.rawId);
  const ext = (cred.getClientExtensionResults() as PrfResults).prf;
  if (ext && ext.enabled === false) throw new PasskeyLockUnsupported();
  // Some platforms return the PRF output at creation; others only on the first use.
  const out = prfOf(cred) ?? (await evaluate([{ id, salt: b64u(salt) }])).out;
  const sealed = await seal(await aesFromSecret(out, salt), words);
  return { id, label: label.slice(0, 80), salt: b64u(salt), ...sealed };
}

/** Unlocks the words with whichever of `keys`' passkeys the person uses. */
export async function unlockWithPasskey(keys: LockedKey[]): Promise<string> {
  if (!keys.length) throw new Error("There's no passkey saved for this vault yet.");
  const { id, out } = await evaluate(keys);
  const k = keys.find((x) => x.id === id);
  if (!k) throw new Error("That passkey isn't one of this vault's.");
  return open(await aesFromSecret(out, unb64u(k.salt)), k.iv, k.ct);
}

/** Locks the words for an invite link; `secret` goes in the link's #fragment, iv/ct to the server. */
export async function lockForInvite(words: string) {
  const secret = rand(32);
  const sealed = await seal(await aesFromSecret(secret, new Uint8Array(32)), words);
  return { secret: b64u(secret), ...sealed };
}
export async function openInvite(secret: string, iv: string, ct: string) {
  const raw = unb64u(secret);
  if (raw.length !== 32) throw new Error("This invite link is incomplete. Ask for the whole link again.");
  return open(await aesFromSecret(raw, new Uint8Array(32)), iv, ct);
}

/** A password-locked backup file the charity keeps itself. */
export const FILE_ROUNDS = 600_000;
export async function lockToFile(words: string, password: string, fingerprint: string) {
  if (password.length < 10) throw new Error("Use a password of at least 10 characters.");
  const salt = rand(16);
  const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: FILE_ROUNDS }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const sealed = await seal(key, words);
  return JSON.stringify({ kind: "crypto4acause-bitcoin-vault-key", version: 1, vault_fingerprint: fingerprint, kdf: "PBKDF2-SHA256", rounds: FILE_ROUNDS, salt: b64u(salt), ...sealed }, null, 2);
}
export async function unlockFile(text: string, password: string) {
  let f: { kind?: unknown; version?: unknown; salt?: unknown; rounds?: unknown; iv?: unknown; ct?: unknown };
  try { f = JSON.parse(text); } catch { throw new Error("That isn't a Crypto 4 A Cause backup file."); }
  if (f?.kind !== "crypto4acause-bitcoin-vault-key" || f.version !== 1 || typeof f.salt !== "string" || typeof f.iv !== "string" || typeof f.ct !== "string") throw new Error("That isn't a Crypto 4 A Cause backup file.");
  const rounds = Number(f.rounds);
  if (!Number.isInteger(rounds) || rounds < 100_000 || rounds > 10_000_000) throw new Error("That backup file isn't valid.");
  const base = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(f.salt as string), iterations: rounds }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  try { return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(f.iv as string) }, key, unb64u(f.ct as string))); }
  catch { throw new Error("Wrong password, or the file is damaged."); }
}

/** A short name for this device, for the list of passkeys. */
export function deviceLabel() {
  const ua = navigator.userAgent;
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux/.test(ua) ? "Linux" : "This device";
  return `${dev} · ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
}
