// The ways into a charity's Bitcoin vault: Face ID (passkey-locked copies of its 12 words), the paper words, a
// password-locked backup file, and backup people. The words are only ever unlocked in this browser; the server keeps
// locked copies it can't open.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Loader2 } from "lucide-react";
import { api, type VaultKeys } from "@/lib/api";
import { vaultAccount, wordsValid, type VaultStatus } from "@/lib/btcVault";
import { deviceLabel, lockForInvite, lockToFile, lockWithNewPasskey, unlockFile, unlockWithPasskey } from "@/lib/vaultKeyLock";
import { useAuth } from "@/hooks/useAuth";

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
export const primaryBtn = "inline-flex items-center gap-2 self-start rounded-none bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60";
const quietBtn = "text-sm font-medium text-ed-brand underline-offset-4 hover:underline disabled:opacity-60";
const input = "h-10 rounded-none border border-border bg-transparent px-3 text-sm text-card-foreground outline-none focus:border-accent";
const eyebrow = "m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const dateText = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export const useVaultKeys = (applicationId: string, enabled = true) =>
  useQuery({ queryKey: ["vault-keys", applicationId], queryFn: () => api.vaultKeys(applicationId), enabled, retry: false, staleTime: 30_000 });

/** Who a new passkey is for, as the device's passkey list shows it. */
export function usePasskeyOwner(organization: string) {
  const { user } = useAuth();
  return { name: user?.email ?? user?.user_metadata?.contact_name ?? organization, displayName: organization };
}

/** Checks that words open this vault (not another one), then hands them on. */
function checkWords(words: string, status: VaultStatus) {
  const w = words.trim().toLowerCase().split(/\s+/).join(" ");
  if (!wordsValid(w)) throw new Error("Those aren't 12 valid words. Check the spelling and order.");
  if (vaultAccount(w).xpub !== status.charity_xpub) throw new Error("Those words belong to a different vault.");
  return w;
}

/** Gets the vault's 12 words into this browser: Face ID, typing them, or a backup file. */
export function UnlockWords({ status, keys, action, onWords }: { status: VaultStatus; keys: VaultKeys["mine"]; action: string; onWords: (words: string) => void | Promise<void> }) {
  const [mode, setMode] = useState<"passkey" | "words" | "file">(keys.length ? "passkey" : "words");
  const [words, setWords] = useState("");
  const [file, setFile] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (get: () => Promise<string>) => {
    setErr(""); setBusy(true);
    try { await onWords(checkWords(await get(), status)); setWords(""); setPassword(""); }
    catch (e) { setErr(/NotAllowedError|abort|cancel/i.test(String((e as Error)?.name) + errText(e)) ? "Face ID was canceled. Try again." : errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-3">
      {mode === "passkey" && (
        <button type="button" disabled={busy} onClick={() => void run(() => unlockWithPasskey(keys))} className={primaryBtn}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {action} with Face ID  →
        </button>
      )}
      {mode === "words" && (
        <>
          <label className="text-sm text-card-foreground" htmlFor="vault-unlock-words">Your 12 words (used in this browser only; never sent)</label>
          <textarea id="vault-unlock-words" value={words} onChange={(e) => setWords(e.target.value)} rows={2} autoComplete="off" spellCheck={false}
            placeholder="word1 word2 … word12" className="w-full rounded-none border border-border bg-transparent px-3 py-2 font-mono text-sm text-card-foreground outline-none focus:border-accent" />
          <button type="button" disabled={busy || !words.trim()} onClick={() => void run(async () => words)} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {action}  →
          </button>
        </>
      )}
      {mode === "file" && (
        <>
          <label className="flex flex-col gap-1 text-sm text-card-foreground">
            Backup file
            <input type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setFile); }} className="text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-card-foreground">
            Its password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={input} />
          </label>
          <button type="button" disabled={busy || !file || !password} onClick={() => void run(() => unlockFile(file, password))} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} {action}  →
          </button>
        </>
      )}
      {err && <p className="m-0 text-sm text-destructive" role="alert">{err}</p>}
      <p className="m-0 flex flex-wrap gap-x-5 gap-y-1">
        {mode !== "passkey" && keys.length > 0 && <button type="button" className={quietBtn} onClick={() => { setErr(""); setMode("passkey"); }}>Use Face ID</button>}
        {mode !== "words" && <button type="button" className={quietBtn} onClick={() => { setErr(""); setMode("words"); }}>Use my 12 words instead</button>}
        {mode !== "file" && <button type="button" className={quietBtn} onClick={() => { setErr(""); setMode("file"); }}>Use a backup file</button>}
      </p>
    </div>
  );
}

function CopyLink({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => void navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
      className="inline-flex items-center gap-1.5 self-start rounded-none border border-border px-3 py-1.5 text-xs font-semibold text-card-foreground hover:border-accent">
      {done ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      {done ? "Copied" : "Copy invite link"}
    </button>
  );
}

const Row = ({ title, tag, note, children }: { title: string; tag?: string; note: React.ReactNode; children?: React.ReactNode }) => (
  <div className="grid gap-3 border-b border-ed-line py-4 md:grid-cols-[220px_1fr_auto] md:items-start md:gap-6">
    <div>
      <p className="m-0 font-editorial text-[24px] leading-tight text-card-foreground">{title}</p>
      {tag && <p className="m-0 font-editorial text-[15px] italic text-ed-brand">{tag}</p>}
    </div>
    <div className="text-sm leading-relaxed text-muted-foreground">{note}</div>
    <div className="flex flex-col items-start gap-2 md:items-end">{children}</div>
  </div>
);

type Action = { kind: "add-device" } | { kind: "show-words" } | { kind: "file" } | { kind: "invite"; name: string; email: string };

/** Ways into the vault, and (for its key holder) backup people. */
export function KeysPanel({ applicationId, organization, status }: { applicationId: string; organization: string; status: VaultStatus }) {
  const qc = useQueryClient();
  const q = useVaultKeys(applicationId);
  const who = usePasskeyOwner(organization);
  const [action, setAction] = useState<Action | null>(null);
  const [shownWords, setShownWords] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ link: string; name: string } | null>(null);
  const [filePw, setFilePw] = useState({ a: "", b: "" });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["vault-keys", applicationId] });
  if (q.isLoading) return <Loader2 className="h-5 w-5 animate-spin text-accent" aria-label="Loading" />;
  if (!q.data) return null; // e.g. the review desk's read-only view
  const k = q.data;
  const act = async (id: string, f: () => Promise<unknown>) => { setErr(""); setBusy(id); try { await f(); refresh(); } catch (e) { setErr(errText(e)); } finally { setBusy(""); } };

  const onWords = async (words: string) => {
    if (!action) return;
    if (action.kind === "add-device") {
      await api.addVaultKey(applicationId, await lockWithNewPasskey(words, who, deviceLabel()));
      setAction(null); refresh();
    } else if (action.kind === "show-words") {
      setShownWords(words); setAction(null);
    } else if (action.kind === "file") {
      if (filePw.a !== filePw.b) throw new Error("The two passwords don't match.");
      const text = await lockToFile(words, filePw.a, status.charity_fingerprint ?? "");
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = "crypto4acause-bitcoin-vault-key.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5_000);
      setFilePw({ a: "", b: "" }); setAction(null);
    } else if (action.kind === "invite") {
      const sealed = await lockForInvite(words);
      const r = await api.inviteVaultMember(applicationId, { name: action.name, email: action.email || undefined, iv: sealed.iv, ct: sealed.ct });
      setInvite({ link: `${window.location.origin}/vault-invite/${r.id}#${sealed.secret}`, name: action.name });
      setName(""); setEmail(""); setAction(null); refresh();
    }
  };
  const unlock = (label: string) => (
    <div className="w-full border-l-2 border-ed-brand pl-4 md:max-w-[360px]">
      <UnlockWords status={status} keys={k.mine} action={label} onWords={onWords} />
      <button type="button" className={`${quietBtn} mt-2`} onClick={() => setAction(null)}>Cancel</button>
    </div>
  );

  return (
    <div className="flex flex-col">
      <p className={`${eyebrow} border-t border-ed-ink pt-4`}>Ways into your vault</p>
      <Row title="Face ID" tag={k.mine.length ? undefined : "Recommended"} note={k.mine.length
        ? <ul className="m-0 list-none p-0">{k.mine.map((m) => (
            <li key={m.id} className="flex items-baseline gap-3">{m.label} · added {dateText(m.created_at)}
              <button type="button" disabled={!!busy} className={quietBtn} onClick={() => { if (confirm(`Remove the passkey "${m.label}"? You'll still have your other ways in.`)) void act(m.id, () => api.removeVaultKey(applicationId, m.id)); }}>Remove</button></li>))}</ul>
        : "Unlock your vault with your face, fingerprint or device PIN instead of typing 12 words. The locked copy we keep can only be opened by your passkey."}>
        {action?.kind === "add-device" ? unlock("Add this device") : <button type="button" className={quietBtn} onClick={() => setAction({ kind: "add-device" })}>{k.mine.length ? "Add this device →" : "Turn on Face ID →"}</button>}
      </Row>
      <Row title="Paper copy" tag="Keep one" note="Your 12 words, written down and kept somewhere safe. A second way in if you ever lose your passkeys, and the way out if Crypto 4 A Cause is ever unavailable.">
        {action?.kind === "show-words" ? unlock("Show my words") : shownWords
          ? <button type="button" className={quietBtn} onClick={() => setShownWords(null)}>Hide my words</button>
          : <button type="button" className={quietBtn} onClick={() => setAction({ kind: "show-words" })}>Show my 12 words →</button>}
      </Row>
      {shownWords && (
        <div className="border-b border-ed-line py-4">
          <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0">
            {shownWords.split(" ").map((w, i) => <li key={i} className="border-y border-ed-line px-3 py-2 font-mono text-sm text-card-foreground"><span className="mr-1.5 text-xs text-muted-foreground">{i + 1}.</span>{w}</li>)}
          </ol>
          <p className="m-0 mt-3 text-xs text-destructive">Write them on paper. Don't photograph them or store them online: anyone with these words and our co-signature could claim your Bitcoin.</p>
        </div>
      )}
      <Row title="Backup file" note="A password-locked file you keep yourself, for example in your own Google Drive. It opens only with its password, which we never see.">
        {action?.kind === "file" ? (
          <div className="flex w-full flex-col gap-2 md:max-w-[360px]">
            <input type="password" placeholder="A password (10+ characters)" value={filePw.a} onChange={(e) => setFilePw({ ...filePw, a: e.target.value })} autoComplete="new-password" className={input} />
            <input type="password" placeholder="The same password again" value={filePw.b} onChange={(e) => setFilePw({ ...filePw, b: e.target.value })} autoComplete="new-password" className={input} />
            {filePw.a.length >= 10 && filePw.a === filePw.b ? unlock("Download") : <button type="button" className={quietBtn} onClick={() => setAction(null)}>Cancel</button>}
          </div>
        ) : <button type="button" className={quietBtn} onClick={() => setAction({ kind: "file" })}>Download →</button>}
      </Row>

      {k.owner && (
        <>
          <p className={`${eyebrow} mt-8 border-t border-ed-ink pt-4`}>Backup people</p>
          <p className="m-0 mt-2 max-w-[640px] text-sm leading-relaxed text-muted-foreground">
            Someone else at your organization, such as your treasurer or a board member, gets their own Face ID into this vault. If you lose access,
            they can still claim with our co-signature. They can claim only after you confirm them here. Invite only people you trust with the
            vault itself: accepting gives them its 12 words, and removing them later stops their claims through us but can’t take the words back.
          </p>
          {(k.members ?? []).map((m) => (
            <Row key={m.user_id} title={m.name} tag={m.status === "confirmed" ? "Backup person" : "Waiting for you to confirm"}
              note={<>
                <span className="block text-card-foreground">Accepted by the account <b className="break-all">{m.account?.email ?? m.account?.wallet ?? "unknown"}</b></span>
                {m.status === "pending" && (m.email && !m.email_matches
                  ? <span className="block text-destructive">That isn't the email you invited ({m.email}). Confirm only if you know this account is theirs.</span>
                  : <span className="block">Confirm only if this account is really theirs. Anyone holding the invite link could have used it.</span>)}
                <span className="block">Joined {dateText(m.joined_at)}{m.confirmed_at ? ` · confirmed ${dateText(m.confirmed_at)}` : ""}</span>
              </>}>
              {m.status === "pending" && <button type="button" disabled={!!busy} className={quietBtn} onClick={() => void act(m.user_id, () => api.confirmVaultMember(applicationId, m.user_id))}>Confirm →</button>}
              <button type="button" disabled={!!busy} className={quietBtn} onClick={() => { if (confirm(`Remove ${m.name}? They won't be able to claim through Crypto 4 A Cause anymore, but they may still know the vault's 12 words. If you don't trust them, claim your Bitcoin out now.`)) void act(m.user_id, () => api.removeVaultMember(applicationId, m.user_id)); }}>Remove</button>
            </Row>
          ))}
          {(k.invites ?? []).map((i) => (
            <Row key={i.id} title={i.name} tag="Invited" note={<>Invite link not used yet · expires {dateText(i.expires_at)}</>}>
              <button type="button" disabled={!!busy} className={quietBtn} onClick={() => void act(i.id, () => api.cancelVaultInvite(applicationId, i.id))}>Cancel invite</button>
            </Row>
          ))}
          {invite && (
            <div className="border-b border-ed-line py-4">
              <p className="m-0 text-sm text-card-foreground">Send this link to {invite.name} yourself, by text, Signal or email. It works once and expires in 7 days.</p>
              <code className="my-2 block break-all border-y border-ed-line p-2 text-[12px] text-card-foreground">{invite.link}</code>
              <CopyLink value={invite.link} />
              <p className="m-0 mt-2 text-xs text-muted-foreground">The part after # carries a one-time key that only their browser reads; it’s never sent to our server. Treat the link like the 12 words: anyone who opens it first can read them.</p>
            </div>
          )}
          <div className="flex flex-col gap-3 py-4 md:flex-row md:items-end">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Their name" className={input} /></label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Email (optional, for your records)<input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourorganization.org" className={`${input} md:w-[300px]`} /></label>
            {action?.kind !== "invite" && <button type="button" disabled={!name.trim()} onClick={() => { setInvite(null); setAction({ kind: "invite", name: name.trim(), email: email.trim() }); }} className={primaryBtn}>Make an invite link  →</button>}
          </div>
          {action?.kind === "invite" && unlock("Make the invite")}
        </>
      )}
      {err && <p className="m-0 mt-3 text-sm text-destructive" role="alert">{err}</p>}
      <div className="mt-8 px-6 py-5" style={{ background: "#f3f1ec" }}>
        <p className={eyebrow}>Coming later</p>
        <p className="m-0 mt-1 font-editorial text-[24px] text-card-foreground">Independent recovery</p>
        <p className="m-0 mt-1 max-w-[720px] text-sm leading-relaxed text-muted-foreground">
          An outside firm will hold a recovery key. If you ever lose every way in, it checks who you are, and after a 30-day wait that you can cancel,
          your Bitcoin moves to a new key you control. Crypto 4 A Cause can never do this alone.
        </p>
      </div>
    </div>
  );
}
