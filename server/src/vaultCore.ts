// Charity Bitcoin vaults: the rules both the server and the charity's browser follow, so they build and sign the
// same transactions. Pure functions only: no keys are stored here and nothing touches the network.
//
// Every donation gets its own address (P2WSH, a bc1q... address every exchange can pay). Its spending rules are the
// miniscript or_d(multi(2,C,P),and_v(v:pk(R),older(52560))):
//   - charity key C and platform key P together, at any time: the claim. The platform signs only a claim that pays
//     the platform fee, so the fee is taken when the charity collects its Bitcoin;
//   - the charity's recovery key R alone, once a payment is 52,560 blocks (about one year) old: the charity never
//     depends on the platform to reach its money.
// C and R come from the charity's own 12 words (made in its browser); the platform holds only P.
import { HDKey } from "@scure/bip32";
import { hex } from "@scure/base";
import * as btc from "@scure/btc-signer";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";

export const VAULT_CSV_BLOCKS = 52_560;
export const VAULT_FEE_BPS = 250;
/** BIP48 account for P2WSH multisig; the charity's xpub and the platform's are both at this path. */
export const VAULT_ACCOUNT_PATH = "m/48'/0'/0'/2'";
export const NET = btc.NETWORK;
export const DUST_SATS = 546;
/** Sequence for claims: final enough, and signals replace-by-fee so a stuck claim can be bumped. */
const CLAIM_SEQUENCE = 0xfffffffd;

export type VaultKeys = { c: Uint8Array; p: Uint8Array; r: Uint8Array };

/** The three keys of donation address `index`: charity C = xpub/0/i, platform P = xpub/0/i, charity recovery R = xpub/1/i. */
export function vaultKeys(charityXpub: string, platformXpub: string, index: number): VaultKeys {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2 ** 31) throw new Error(`bad vault index ${index}`);
  const C = HDKey.fromExtendedKey(charityXpub), P = HDKey.fromExtendedKey(platformXpub);
  return { c: C.deriveChild(0).deriveChild(index).publicKey!, p: P.deriveChild(0).deriveChild(index).publicKey!, r: C.deriveChild(1).deriveChild(index).publicKey! };
}

/** The witness script; an address commits to it, so it must never change for existing addresses. */
export function vaultScript(k: VaultKeys): Uint8Array {
  return btc.Script.encode([2, k.c, k.p, 2, "CHECKMULTISIG", "IFDUP", "NOTIF", k.r, "CHECKSIGVERIFY", VAULT_CSV_BLOCKS, "CHECKSEQUENCEVERIFY", "ENDIF"]);
}
export const vaultOutScript = (script: Uint8Array) => btc.OutScript.encode({ type: "wsh", hash: sha256(script) });
export const vaultAddress = (script: Uint8Array) => btc.Address(NET).encode({ type: "wsh", hash: sha256(script) });

/** The platform's share of a claim, from the total being claimed. */
export const platformFee = (totalSats: number) => Math.floor((totalSats * VAULT_FEE_BPS) / 10_000);
/**
 * The fee a claim must pay the treasury. Below 21,840 sats the 2.5% share is under 546 sats, which Bitcoin won't relay
 * as its own output, so small claims pay no platform fee rather than being stuck.
 */
export const claimFee = (totalSats: number) => { const f = platformFee(totalSats); return f >= DUST_SATS ? f : 0; };

export type ClaimInput = { txid: string; vout: number; value: number; script: Uint8Array };
export type ClaimOutput = { address: string; amount: number };

/** The unsigned spend of vault coins. `recovery` builds the charity-alone spend (each input waits the full year). */
export function vaultSpend(inputs: ClaimInput[], outputs: ClaimOutput[], recovery = false) {
  if (!inputs.length || !outputs.length) throw new Error("a spend needs inputs and outputs");
  const tx = new btc.Transaction({ version: 2, allowUnknownInputs: true });
  for (const i of inputs) {
    tx.addInput({
      txid: i.txid, index: i.vout, witnessUtxo: { script: vaultOutScript(i.script), amount: BigInt(i.value) }, witnessScript: i.script,
      sequence: recovery ? VAULT_CSV_BLOCKS : CLAIM_SEQUENCE,
    });
  }
  for (const o of outputs) {
    if (!Number.isSafeInteger(o.amount) || o.amount < DUST_SATS) throw new Error(`output below dust: ${o.amount}`);
    tx.addOutputAddress(o.address, BigInt(o.amount), NET);
  }
  return tx;
}

/** What each key signs for input `idx` (BIP143, SIGHASH_ALL). */
export const spendDigest = (tx: btc.Transaction, idx: number, i: ClaimInput) => tx.preimageWitnessV0(idx, i.script, btc.SigHash.ALL, BigInt(i.value));

/** DER signature + SIGHASH_ALL byte, low-S. */
export function signDigest(priv: Uint8Array, digest: Uint8Array): Uint8Array {
  const der = secp256k1.sign(digest, priv, { prehash: false, lowS: true, format: "der" });
  return Uint8Array.from([...der, btc.SigHash.ALL]);
}

export function verifySig(sig: Uint8Array, digest: Uint8Array, pub: Uint8Array): boolean {
  if (sig.length < 9 || sig[sig.length - 1] !== btc.SigHash.ALL) return false;
  try {
    return secp256k1.verify(sig.slice(0, -1), digest, pub, { prehash: false, lowS: true, format: "der" });
  } catch {
    return false;
  }
}

/** Claim witness: CHECKMULTISIG's dummy, then C's and P's signatures in script order. */
export const claimWitness = (sigC: Uint8Array, sigP: Uint8Array, script: Uint8Array) => [new Uint8Array(0), sigC, sigP, script];
/** Recovery witness: R's signature, then an empty dummy and two empty signatures so the 2-of-2 fails cleanly. */
export const recoveryWitness = (sigR: Uint8Array, script: Uint8Array) => [sigR, new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), script];

export function finalize(tx: btc.Transaction, witnesses: Uint8Array[][]) {
  witnesses.forEach((w, idx) => tx.updateInput(idx, { finalScriptWitness: w }, true));
  const raw = tx.extract();
  return { hex: hex.encode(raw), txid: tx.id, vsize: tx.vsize };
}

/** The 8-hex fingerprint of a master key (for key origins in the descriptor). */
export const fingerprintHex = (k: HDKey) => k.fingerprint.toString(16).padStart(8, "0");

/** Output descriptor for the charity's vault, importable into wallets that understand miniscript (e.g. Bitcoin Core, Liana). */
export function vaultDescriptor(charity: { xpub: string; fingerprint: string }, platform: { xpub: string; fingerprint: string }) {
  const o = (fp: string) => `[${fp}/48h/0h/0h/2h]`;
  const d = `wsh(or_d(multi(2,${o(charity.fingerprint)}${charity.xpub}/0/*,${o(platform.fingerprint)}${platform.xpub}/0/*),` +
    `and_v(v:pk(${o(charity.fingerprint)}${charity.xpub}/1/*),older(${VAULT_CSV_BLOCKS}))))`;
  return `${d}#${descriptorChecksum(d)}`;
}

// BIP-380 descriptor checksum.
const INPUT_CHARSET = "0123456789()[],'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#\"\\ ";
const CHECKSUM_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GENERATOR = [0xf5dee51989n, 0xa9fdca3312n, 0x1bab10e32dn, 0x3706b1677an, 0x644d626ffdn];
export function descriptorChecksum(s: string): string {
  const symbols: number[] = [];
  let groups: number[] = [];
  for (const ch of s) {
    const v = INPUT_CHARSET.indexOf(ch);
    if (v < 0) throw new Error(`descriptor has an invalid character: ${ch}`);
    symbols.push(v & 31);
    groups.push(v >> 5);
    if (groups.length === 3) { symbols.push(groups[0]! * 9 + groups[1]! * 3 + groups[2]!); groups = []; }
  }
  if (groups.length === 1) symbols.push(groups[0]!);
  else if (groups.length === 2) symbols.push(groups[0]! * 3 + groups[1]!);
  symbols.push(0, 0, 0, 0, 0, 0, 0, 0);
  let chk = 1n;
  for (const value of symbols) {
    const top = chk >> 35n;
    chk = ((chk & 0x7ffffffffn) << 5n) ^ BigInt(value);
    for (let i = 0; i < 5; i++) if ((top >> BigInt(i)) & 1n) chk ^= GENERATOR[i]!;
  }
  chk ^= 1n;
  let out = "";
  for (let i = 0; i < 8; i++) out += CHECKSUM_CHARSET[Number((chk >> BigInt(5 * (7 - i))) & 31n)];
  return out;
}

/** An extended public key at the vault account depth (4), public only. */
export function isVaultXpub(x: unknown): x is string {
  if (typeof x !== "string" || !/^xpub[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(x)) return false;
  try {
    const k = HDKey.fromExtendedKey(x);
    return k.depth === 4 && !k.privateKey && !!k.publicKey;
  } catch {
    return false;
  }
}
