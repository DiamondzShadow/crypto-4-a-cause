// A charity's Bitcoin vault on its dashboard: set it up (12 words made in this browser), see what's waiting, claim
// it to any Bitcoin address, and the way to move it alone after a year.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Loader2, ShieldCheck, Vault } from "lucide-react";
import { api } from "@/lib/api";
import { FEE_FROM_SATS, VAULT_CSV_BLOCKS, buildClaim, buildRecovery, isBitcoinAddress, newWords, vaultAccount, type VaultStatus } from "@/lib/btcVault";
import { PasskeyLockUnsupported, deviceLabel, lockWithNewPasskey, passkeyLockSupport } from "@/lib/vaultKeyLock";
import { KeysPanel, UnlockWords, primaryBtn, usePasskeyOwner, useVaultKeys } from "@/components/VaultKeys";

const btcText = (sats: number) => (sats / 1e8).toFixed(8).replace(/\.?0+$/, "") || "0";
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
      className="inline-flex items-center gap-1.5 rounded-none border border-border px-3 py-1.5 text-xs font-semibold text-card-foreground hover:border-accent"
    >
      {done ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      {done ? "Copied" : label}
    </button>
  );
}

const WordsInput = ({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) => (
  <textarea
    id={id}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    rows={2}
    autoComplete="off"
    spellCheck={false}
    placeholder="word1 word2 … word12"
    className="w-full rounded-none border border-border bg-transparent px-3 py-2 font-mono text-sm text-card-foreground outline-none focus:border-accent"
  />
);

/** First-time setup: make 12 words, have them written down and checked, then send only the public key. */
function VaultSetup({ applicationId, organization, onDone }: { applicationId: string; organization: string; onDone: () => void }) {
  const words = useMemo(() => newWords(), []);
  const list = words.split(" ");
  const [step, setStep] = useState<"intro" | "write" | "check">("intro");
  const who = usePasskeyOwner(organization);
  const [passkeys, setPasskeys] = useState<boolean | undefined>(undefined);
  useEffect(() => { void passkeyLockSupport().then(setPasskeys); }, []);
  // Face ID: lock the words to a new passkey first, then save the vault's public key and the locked copy.
  const protect = async () => {
    setErr(""); setBusy(true);
    try {
      const locked = await lockWithNewPasskey(words, who, deviceLabel());
      const { xpub, fingerprint } = vaultAccount(words);
      // One request: the vault goes live only together with its Face ID copy.
      await api.setVault(applicationId, { xpub, fingerprint, key: locked });
      onDone();
    } catch (e) {
      if (e instanceof PasskeyLockUnsupported) { setPasskeys(false); setErr("Face ID locking isn't available in this browser, so write down your 12 words instead."); setStep("write"); }
      else setErr(/NotAllowedError|abort|cancel/i.test(String((e as Error)?.name) + errText(e)) ? "Face ID was canceled. Try again, or write down your 12 words instead." : errText(e));
    } finally {
      setBusy(false);
    }
  };
  const [w3, setW3] = useState("");
  const [w9, setW9] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const confirm = async () => {
    setErr("");
    if (w3.trim().toLowerCase() !== list[2] || w9.trim().toLowerCase() !== list[8]) { setErr("Those words don't match. Check what you wrote down."); return; }
    setBusy(true);
    try {
      const { xpub, fingerprint } = vaultAccount(words);
      await api.setVault(applicationId, { xpub, fingerprint });
      onDone();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (step === "intro") {
    return (
      <div className="flex flex-col gap-3 text-sm text-muted-foreground">
        <p className="m-0">
          Your Bitcoin vault lets donors give Bitcoin from any wallet, exchange or app, including Cash App and Coinbase, in any amount and with no
          time limit. Each gift lands in an address that your organization and Crypto 4 A Cause hold together. You claim it to your own wallet or
          account whenever you like, and the 2.5% platform fee is taken at that moment (claims under {btcText(FEE_FROM_SATS)} BTC pay none).
        </p>
        <p className="m-0">
          Setting up makes your vault's key in this browser and locks it to your face, fingerprint or device PIN. We keep only the locked copy,
          which we can't open. Claiming is then one tap. You can also write the key down as 12 words, and add a backup person afterward.
        </p>
        {passkeys !== false && (
          <button type="button" disabled={busy} onClick={() => void protect()} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Protect with Face ID  →
          </button>
        )}
        {err && <p className="m-0 text-sm text-destructive" role="alert">{err}</p>}
        <button type="button" onClick={() => setStep("write")} className={passkeys === false ? primaryBtn : "self-start text-sm font-medium text-ed-brand underline-offset-4 hover:underline"}>
          {passkeys === false ? "Set up with 12 words  →" : "Write down 12 words instead"}
        </button>
      </div>
    );
  }
  if (step === "write") {
    return (
      <div className="flex flex-col gap-3">
        {err && <p className="m-0 text-sm text-destructive" role="alert">{err}</p>}
        <p className="m-0 text-sm font-semibold text-card-foreground">Write these 12 words down, in order, on paper. Keep them somewhere safe.</p>
        <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0">
          {list.map((w, i) => (
            <li key={i} className="border-y border-ed-line bg-transparent px-3 py-2 font-mono text-sm text-card-foreground">
              <span className="mr-1.5 text-xs text-muted-foreground">{i + 1}.</span>{w}
            </li>
          ))}
        </ol>
        <p className="m-0 text-xs text-destructive">
          Anyone with these words and our co-signature could claim your Bitcoin, and losing them means you can't. Don't photograph them or store them
          online.
        </p>
        <button type="button" onClick={() => setStep("check")} className="self-start rounded-none bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
          I've written them down
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-sm font-semibold text-card-foreground">Check your copy</p>
      <label className="flex flex-col gap-1 text-sm text-card-foreground">
        Word 3
        <input value={w3} onChange={(e) => setW3(e.target.value)} autoComplete="off" spellCheck={false} className="h-10 rounded-none border border-border bg-transparent px-3 font-mono text-sm outline-none focus:border-accent" />
      </label>
      <label className="flex flex-col gap-1 text-sm text-card-foreground">
        Word 9
        <input value={w9} onChange={(e) => setW9(e.target.value)} autoComplete="off" spellCheck={false} className="h-10 rounded-none border border-border bg-transparent px-3 font-mono text-sm outline-none focus:border-accent" />
      </label>
      {err && <p className="m-0 text-sm text-destructive" role="alert">{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setStep("write")} className="rounded-none border border-border px-4 py-2.5 text-sm font-semibold text-card-foreground">Back</button>
        <button type="button" disabled={busy} onClick={() => void confirm()} className="inline-flex items-center gap-2 rounded-none bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Finish setup
        </button>
      </div>
    </div>
  );
}

/** Claim every confirmed coin to an address the charity chooses: unlock the key here, check the amounts, send. */
function ClaimForm({ applicationId, status, onClaimed }: { applicationId: string; status: VaultStatus; onClaimed: () => void }) {
  const keys = useVaultKeys(applicationId);
  const [to, setTo] = useState("");
  const [words, setWords] = useState("");
  const [rate, setRate] = useState(String(status.fee_rate ?? 2));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState<{ txid: string; amount: number } | null>(null);
  const built = useMemo(() => {
    if (!words || !isBitcoinAddress(to)) return null;
    try { return buildClaim(words, status, to, Number(rate)); } catch (e) { return { error: errText(e) }; }
  }, [words, to, rate, status]);
  const claim = async () => {
    if (!built || "error" in built) return;
    setErr("");
    setBusy(true);
    try {
      const r = await api.claimVault(applicationId, built.body);
      setSent({ txid: r.txid, amount: built.summary.amount });
      setWords("");
      onClaimed();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <p className="m-0 border-y border-ed-line bg-transparent p-3 text-sm text-card-foreground">
        Claimed: {btcText(sent.amount)} BTC is on its way.{" "}
        <a href={`https://mempool.space/tx/${sent.txid}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent">
          View the transaction <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </p>
    );
  }
  const preview = built && !("error" in built) ? built.summary : null;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm text-card-foreground">
        Send to (your own Bitcoin wallet, or your exchange account's Bitcoin deposit address)
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="bc1…" autoComplete="off" spellCheck={false} className="h-10 rounded-none border border-border bg-transparent px-3 font-mono text-sm outline-none focus:border-accent" />
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Network fee rate (sat/vB)
        <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className="h-8 w-20 rounded-none border border-border bg-transparent px-2 text-sm text-card-foreground outline-none focus:border-accent" />
      </label>
      {!words && (isBitcoinAddress(to)
        ? <UnlockWords status={status} keys={keys.data?.mine ?? []} action="Unlock to claim" onWords={setWords} />
        : <p className="m-0 text-xs text-muted-foreground">Enter the address first; then unlock your key to see the exact amounts.</p>)}
      {built && "error" in built && <p className="m-0 text-sm text-destructive">{built.error}</p>}
      {preview && (
        <p className="m-0 border-y border-ed-line bg-transparent p-3 text-sm text-card-foreground">
          Claiming {btcText(preview.total)} BTC: <b>{btcText(preview.amount)} BTC to you</b>, {preview.fee ? <>{btcText(preview.fee)} BTC platform fee (2.5%),</> : <>no platform fee (under {btcText(FEE_FROM_SATS)} BTC),</>}{" "}
          {preview.minerFee.toLocaleString("en-US")} sats network fee.
        </p>
      )}
      {err && <p className="m-0 text-sm text-destructive" role="alert">{err}</p>}
      {preview && (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" disabled={busy} onClick={() => void claim()} className={primaryBtn}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Send {btcText(preview.amount)} BTC  →
          </button>
          <button type="button" onClick={() => setWords("")} className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline">Lock again</button>
        </div>
      )}
    </div>
  );
}

/** The charity's way out without the platform: coins a year old can be moved with its words alone. */
function Recovery({ status }: { status: VaultStatus }) {
  const [to, setTo] = useState("");
  const [words, setWords] = useState("");
  const [out, setOut] = useState<{ hex: string; txid: string } | null>(null);
  const [err, setErr] = useState("");
  const tip = status.tip_height ?? 0;
  const ready = (status.coins ?? []).filter((c) => c.confirmed && c.recoverable_at_height != null && tip >= c.recoverable_at_height);
  return (
    <details className="rounded-none border border-border p-3">
      <summary className="cursor-pointer text-sm font-semibold text-card-foreground">If Crypto 4 A Cause is ever unavailable</summary>
      <div className="mt-3 flex flex-col gap-3 text-xs text-muted-foreground">
        <p className="m-0">
          Each donation can be moved with your 12 words alone once it is {VAULT_CSV_BLOCKS.toLocaleString("en-US")} blocks (about one year) old, without
          us and without the platform fee. Your vault's descriptor lets wallets that support it (such as Liana or Bitcoin Core) see and move it:
        </p>
        {status.descriptor && (
          <div className="flex flex-col gap-2">
            <code className="block break-all border-y border-ed-line bg-transparent p-2 text-[11px] text-card-foreground">{status.descriptor}</code>
            <CopyButton value={status.descriptor} label="Copy descriptor" />
          </div>
        )}
        {ready.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-card-foreground">{ready.length} donation(s) can be moved by you alone now.</p>
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send to bc1…" className="h-9 rounded-none border border-border bg-transparent px-3 font-mono text-sm text-card-foreground" />
            <WordsInput id="vault-words-recover" value={words} onChange={setWords} />
            <button
              type="button"
              onClick={() => { setErr(""); try { setOut(buildRecovery(words, status, to, status.fee_rate ?? 2)); } catch (e) { setErr(errText(e)); } }}
              className="self-start rounded-none border border-border px-3 py-1.5 text-sm font-semibold text-card-foreground"
            >
              Sign the transaction
            </button>
            {err && <p className="m-0 text-destructive">{err}</p>}
            {out && (
              <>
                <p className="m-0">Broadcast this signed transaction from any Bitcoin node or at mempool.space/tx/push:</p>
                <code className="block break-all border-y border-ed-line bg-transparent p-2 text-[11px] text-card-foreground">{out.hex}</code>
                <CopyButton value={out.hex} label="Copy transaction" />
              </>
            )}
          </div>
        ) : (
          <p className="m-0">Nothing is a year old yet, so claims go through the platform for now.</p>
        )}
      </div>
    </details>
  );
}

const BtcVaultPanel = ({ application }: { application: { id: string; organization_name: string; btc_vault?: { xpub: string } | null } }) => {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["btc-vault", application.id],
    queryFn: () => api.vaultStatus(application.id),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const s = status.data;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["btc-vault", application.id] });
  return (
    <div className="border-t border-ed-ink pt-5">
      <div className="mb-4 flex items-center gap-2">
        <div className="hidden">
          <Vault className="h-4 w-4 text-accent" />
        </div>
        <div>
          <p className="font-editorial text-[32px] leading-tight text-card-foreground">Bitcoin vault</p>
          <p className="text-xs text-muted-foreground">{application.organization_name}</p>
        </div>
      </div>
      {status.isLoading && <Loader2 className="h-5 w-5 animate-spin text-accent" aria-label="Loading" />}
      {status.error && <p className="m-0 text-sm text-destructive">{errText(status.error)}</p>}
      {s && !s.enabled && <p className="m-0 text-sm text-muted-foreground">Bitcoin vaults are being switched on. Check back soon.</p>}
      {s?.enabled && !s.set_up && <VaultSetup applicationId={application.id} organization={application.organization_name} onDone={refresh} />}
      {s?.enabled && s.set_up && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="border-y border-ed-line bg-transparent px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ready to claim</p>
              <p className="mt-1 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">{btcText(s.claimable_sats ?? 0)} BTC</p>
            </div>
            <div className="border-y border-ed-line bg-transparent px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Confirming</p>
              <p className="mt-1 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">{btcText(s.pending_sats ?? 0)} BTC</p>
            </div>
          </div>
          {(s.claimable_sats ?? 0) > 0 ? (
            <ClaimForm applicationId={application.id} status={s} onClaimed={refresh} />
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Bitcoin you can claim appears here once its gift confirms.</p>
          )}
          <p className="m-0 flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            Crypto 4 A Cause holds one of the two keys and signs only claims that pay the 2.5% fee (none under {btcText(FEE_FROM_SATS)} BTC). It can't move your Bitcoin on its own.
          </p>
          <KeysPanel applicationId={application.id} organization={application.organization_name} status={s} />
          <Recovery status={s} />
        </div>
      )}
    </div>
  );
};

export default BtcVaultPanel;
