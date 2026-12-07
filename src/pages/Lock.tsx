import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useActiveAccount, useActiveWalletChain, useSwitchActiveWalletChain } from "thirdweb/react";
import { prepareContractCall, sendAndConfirmTransaction, type PreparedTransaction } from "thirdweb";
import { toUnits } from "thirdweb/utils";
import { arbC4CContract, arbitrumChain, C4C_LOCK, explorer, lockContract, passContract } from "@/lib/contracts";
import { fmtC4C, powerFor, readLockState, readOwnedPasses } from "@/lib/lock";
import { useToast } from "@/hooks/use-toast";
import SitePage from "@/components/site/SitePage";
import { PageHead, wrap } from "@/components/site/editorial";
import jar from "@/assets/photos/jar.webp";
import WalletButton from "@/components/site/WalletButton";

const DURATIONS = [
  { label: "30 days", seconds: 30 * 86_400 },
  { label: "3 months", seconds: 90 * 86_400 },
  { label: "6 months", seconds: 180 * 86_400 },
  { label: "1 year", seconds: 365 * 86_400 },
];

const fmtDate = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
// A choice set as serif type: the chosen one underlined in green.
const chip = (on: boolean) =>
  `py-2 text-left font-editorial text-[28px] leading-tight ${on ? "text-ed-ink underline decoration-ed-brand decoration-2 underline-offset-[10px]" : "text-ed-muted hover:text-ed-ink"}`;
const bar = "inline-flex items-center justify-between gap-6 bg-ed-brand px-6 py-4 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60";

const Lock = () => {
  const account = useActiveAccount();
  const chain = useActiveWalletChain();
  const switchChain = useSwitchActiveWalletChain();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [amount, setAmount] = useState("");
  const [seconds, setSeconds] = useState(DURATIONS[3].seconds);
  const [passId, setPassId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const onArb = chain?.id === arbitrumChain.id;

  const state = useQuery({ queryKey: ["lock", account?.address], queryFn: () => readLockState(account!.address), enabled: !!account });
  const passes = useQuery({ queryKey: ["passes", account?.address], queryFn: () => readOwnedPasses(account!.address), enabled: !!account });
  const s = state.data;
  const now = Math.floor(Date.now() / 1000);
  const active = !!s && s.amount > 0n && s.end > now;
  const ended = !!s && s.amount > 0n && s.end <= now;

  let raw = 0n;
  try {
    raw = amount ? toUnits(amount, 18) : 0n;
  } catch {
    raw = 0n;
  }
  const preview = powerFor(raw, seconds, passId !== null);

  const run = async (label: string, txs: PreparedTransaction[], done: string) => {
    if (!account) return;
    setBusy(label);
    try {
      let hash = "";
      for (const tx of txs) hash = (await sendAndConfirmTransaction({ account, transaction: tx })).transactionHash;
      toast({ title: done, description: hash ? `Transaction ${hash}` : undefined });
      setAmount("");
      setPassId(null);
      await qc.invalidateQueries({ queryKey: ["lock", account.address] });
      await qc.invalidateQueries({ queryKey: ["passes", account.address] });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: /reject|denied|cancel/i.test(msg) ? "Cancelled" : "That didn't go through", description: msg.slice(0, 200), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const lockNow = () => {
    if (!s || raw === 0n) return;
    const txs: PreparedTransaction[] = [];
    if (s.allowance < raw) txs.push(prepareContractCall({ contract: arbC4CContract(), method: "function approve(address spender, uint256 value) returns (bool)", params: [C4C_LOCK, raw] }));
    txs.push(prepareContractCall({ contract: lockContract(), method: "function lock(uint256 amount, uint256 duration)", params: [raw, BigInt(seconds)] }));
    if (passId !== null && (s.passId === 0n)) {
      txs.push(prepareContractCall({ contract: passContract(), method: "function approve(address to, uint256 tokenId)", params: [C4C_LOCK, BigInt(passId)] }));
      txs.push(prepareContractCall({ contract: lockContract(), method: "function depositPass(uint256 passId)", params: [BigInt(passId)] }));
    }
    run("lock", txs, "C4C locked");
  };
  const extend = () => run("extend", [prepareContractCall({ contract: lockContract(), method: "function extend(uint256 duration)", params: [BigInt(seconds)] })], "Lock extended");
  const addPass = (id: number) =>
    run("pass", [
      prepareContractCall({ contract: passContract(), method: "function approve(address to, uint256 tokenId)", params: [C4C_LOCK, BigInt(id)] }),
      prepareContractCall({ contract: lockContract(), method: "function depositPass(uint256 passId)", params: [BigInt(id)] }),
    ], "Founder Pass added");
  const withdraw = () => run("withdraw", [prepareContractCall({ contract: lockContract(), method: "function withdraw()", params: [] })], "C4C withdrawn");

  const wallet = <WalletButton chain={arbitrumChain} />;

  const canAct = !!account && onArb && !busy;
  const gate = !account ? (
    <div className="flex flex-col items-start gap-3"><p className="m-0 text-ed-muted">Connect the wallet that holds your C4C on Arbitrum.</p>{wallet}</div>
  ) : !onArb ? (
    <button type="button" onClick={() => switchChain(arbitrumChain)} className={`self-start ${bar}`}>Switch to Arbitrum <span aria-hidden="true">→</span></button>
  ) : null;

  return (
    <SitePage headerRight={account ? wallet : undefined}>
      <PageHead
        folio="Lock C4C"
        title={<>Lock it away,<br />and have a say.</>}
        lede="Locked C4C becomes voting power over where grants and the endowment’s interest go. The longer you lock, the more it counts. When the lock ends, you take back exactly what you put in."
        photo={jar}
        alt="A heavy glass jar of old coins with a clasp lid on a windowsill"
        caption="Put by, for later."
      />
      <div className={`${wrap} pb-24`}>
        <div className="grid gap-14 border-t border-ed-ink pt-10 md:grid-cols-12 md:gap-8">
          <section className="flex min-w-0 flex-col gap-10 md:col-span-7">
            {gate}
            {account && onArb && state.isLoading && <Loader2 className="h-6 w-6 animate-spin text-ed-accent" aria-label="Loading" />}

            {s && ended && (
              <div className="flex flex-col gap-4 border-y border-ed-line py-6">
                <p className="m-0 font-editorial text-[26px] leading-tight">Your lock of {fmtC4C(s.amount)} C4C ended on {fmtDate(s.end)}.</p>
                <button type="button" disabled={!canAct} onClick={withdraw} className={`self-start ${bar}`}>
                  {busy === "withdraw" ? "Withdrawing…" : s.passId > 0n ? "Withdraw C4C and Founder Pass" : "Withdraw C4C"}
                </button>
              </div>
            )}

            {s && s.balance === 0n && s.amount === 0n && (
              <div className="flex flex-col gap-2 border-y border-ed-line py-6">
                <p className="m-0 font-editorial text-[26px] leading-tight">This wallet has no C4C on Arbitrum yet.</p>
                <p className="m-0 text-[15px] leading-relaxed text-ed-muted">
                  Holders of the original Polygon C4C receive the new C4C one for one when claiming opens. Locking works as soon as you hold it.
                </p>
              </div>
            )}

            {s && !ended && (s.balance > 0n || active) && (
              <>
                {s.balance > 0n && (
                  <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
                    <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{active ? "Add to your lock" : "Amount to lock"}</legend>
                    <div className="flex gap-3">
                      <label className="flex flex-1 flex-col gap-1.5 text-sm">
                        <span className="sr-only">Amount of C4C</span>
                        <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className="h-14 border-0 border-b border-ed-ink bg-transparent font-editorial text-[36px] outline-none focus:border-ed-brand" />
                      </label>
                      <button type="button" onClick={() => setAmount(String(Number(s.balance / 10n ** 14n) / 10_000))} className="self-end pb-2 text-[16px] text-ed-ink underline underline-offset-4">All</button>
                    </div>
                    <p className="m-0 text-sm text-ed-muted">Available: {fmtC4C(s.balance)} C4C</p>
                  </fieldset>
                )}
                <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
                  <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{active ? "Extend to" : "Lock for"}</legend>
                  <div className="flex flex-wrap gap-x-8 gap-y-2">
                    {DURATIONS.map((d) => (
                      <button key={d.seconds} type="button" aria-pressed={seconds === d.seconds} onClick={() => setSeconds(d.seconds)} className={chip(seconds === d.seconds)}>{d.label}</button>
                    ))}
                  </div>
                </fieldset>
                {!active && (passes.data?.length ?? 0) > 0 && (
                  <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                    <legend className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Deposit a Founder Pass (adds 25%)</legend>
                    <div className="flex flex-wrap gap-x-8 gap-y-2">
                      <button type="button" aria-pressed={passId === null} onClick={() => setPassId(null)} className={chip(passId === null)}>None</button>
                      {passes.data!.map((p) => (
                        <button key={p.id} type="button" aria-pressed={passId === p.id} onClick={() => setPassId(p.id)} className={chip(passId === p.id)}>#{p.id} {p.tier}</button>
                      ))}
                    </div>
                    <p className="m-0 text-sm text-ed-muted">It comes back to you with your C4C when the lock ends.</p>
                  </fieldset>
                )}
                <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                  {s.balance > 0n && (
                    <button type="button" disabled={!canAct || raw === 0n || raw > s.balance} onClick={lockNow} className={bar}>
                      {busy === "lock" ? "Confirm in your wallet…" : active ? `Add ${amount || 0} C4C` : `Lock ${amount || 0} C4C`}
                    </button>
                  )}
                  {active && (
                    <button type="button" disabled={!canAct || now + seconds <= s.end} onClick={extend} className="text-[16px] text-ed-ink underline decoration-ed-line underline-offset-[5px] hover:decoration-ed-ink disabled:cursor-not-allowed disabled:opacity-50">
                      {busy === "extend" ? "Confirm in your wallet…" : "Extend lock"}
                    </button>
                  )}
                </div>
                {active && s.passId === 0n && (passes.data?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-ed-muted">Add a Founder Pass to this lock:</span>
                    {passes.data!.map((p) => (
                      <button key={p.id} type="button" disabled={!canAct} onClick={() => addPass(p.id)} className="font-editorial text-[20px] text-ed-brand underline underline-offset-4">#{p.id} {p.tier}</button>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          <aside className="flex min-w-0 flex-col gap-12 md:col-span-4 md:col-start-9">
            <div className="flex flex-col gap-3.5 text-ed-ink">
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{active ? "Your voting power" : "Voting power for this lock"}</p>
              <p className="m-0 font-editorial text-[72px] leading-none tracking-[-0.02em] text-ed-ink md:text-[88px]">{fmtC4C(active ? s!.votes : preview)}</p>
              <p className="m-0 text-[15px] leading-normal text-ed-muted">
                {active
                  ? `${fmtC4C(s!.amount)} C4C locked${s!.passId > 0n ? ` with Founder Pass #${s!.passId}` : ""}.`
                  : "Amount × (1 + lock time ÷ one year), plus 25% with a Founder Pass."}
              </p>
              <div className="flex items-baseline justify-between border-y border-ed-ink py-3.5 text-[15px]">
                <span className="text-ed-muted">Unlocks</span>
                <span className="font-editorial text-[22px]">{active ? fmtDate(s!.end) : fmtDate(now + seconds)}</span>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <h2 className="m-0 font-editorial text-[30px] leading-tight">What a lock gives you</h2>
              <ul className="m-0 list-none border-t border-ed-line p-0 text-[15px] text-[#3A352F] [&>li]:border-b [&>li]:border-ed-line [&>li]:py-3">
                <li>A vote on which charities the endowment's interest funds</li>
                <li>Founder standing on your profile, with a pass deposited</li>
                <li>First notice when new causes open on the platform</li>
              </ul>
              <p className="m-0 text-[13px] leading-normal text-ed-muted">
                A lock pays nothing out. C4C carries no share of fees, revenue or profits. The lock contract has no admin, so no one else can move your tokens.{" "}
                <Link to="/legal/c4c">C4C disclosure</Link> ·{" "}
                <a href={explorer.arbAddress(C4C_LOCK)} target="_blank" rel="noopener noreferrer">Lock contract</a>
              </p>
            </div>
          </aside>
        </div>
      </div>
    </SitePage>
  );
};

export default Lock;
