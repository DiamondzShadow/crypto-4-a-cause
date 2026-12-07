
import { Vote, Scale, CalendarClock, Landmark, ExternalLink, CheckCircle2, Wallet, ShieldCheck } from "lucide-react";
import { ConnectButton, useActiveAccount, useSendTransaction } from "thirdweb/react";
import SitePage from "@/components/site/SitePage";
import { Folio, PageHead, SectionTitle, wrap } from "@/components/site/editorial";
import meeting from "@/assets/photos/meeting.webp";
import LegalDisclaimer from "@/components/LegalDisclaimer";
import { useToast } from "@/hooks/use-toast";
import { SITE_WALLETS, thirdwebClient, thirdwebConfigured } from "@/lib/c4c";
import { Link } from "react-router-dom";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  governanceConfigured,
  govChain,
  govAddressUrl,
  prepareCastVote,
  prepareSelfDelegate,
  prepareQueue,
  prepareExecute,
  prepareProposeAllocation,
  PROPOSAL_STATE,
  GOV,
} from "@/lib/governance";
import { useGovSnapshot, useVotingPower, useLatestProposal } from "@/hooks/useGovernance";

const fmtUsd = (n?: number | null) => (n == null ? "—" : `$${Math.round(n).toLocaleString()}`);
const fmtCompact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n.toLocaleString());

const MODEL = [
  {
    icon: Landmark,
    title: "A protocol-funded pool",
    body: "The grant pool is funded by C4C trading fees, Strategic Reserve yield and Cause-IP royalties — never by skimming donations. Direct gifts still go 100% to the charity.",
  },
  {
    icon: Vote,
    title: "The DAO votes allocation",
    body: "Each epoch, C4C holders vote how to split the pool across charities that have already been vetted. The community decides the split, not the eligibility.",
  },
  {
    icon: Scale,
    title: "Locked C4C votes",
    body: "One unit of lock power is one vote: locked C4C counts more for longer locks and with a Founder Pass. No identity check. The Foundation's treasury can't vote or propose, so it can't decide grants.",
  },
  {
    icon: CalendarClock,
    title: "Timelocked execution",
    body: "A passed vote queues through a timelock, then the EpochDistributor pays each charity its share on-chain. Every grant is auditable.",
  },
];

const Govern = () => {
  const account = useActiveAccount();
  const { toast } = useToast();
  const { mutateAsync: sendTransaction, isPending } = useSendTransaction();

  const snap = useGovSnapshot();
  const power = useVotingPower(account?.address);
  const proposal = useLatestProposal(account?.address);
  const p = proposal.data;

  const isActive = p?.state === 1; // Active
  const totalVotes = p ? p.forVotes + p.against + p.abstain : 0;
  const pct = (v: number) => (totalVotes > 0 ? (v / totalVotes) * 100 : 0);

  // Approved charities are the candidate recipients for a proposal.
  const approvedCharities = useQuery({
    queryKey: ["gov-approved-charities"],
    queryFn: async () => (await api.charities()).filter((c) => !!c.wallet_address),
    enabled: governanceConfigured,
  });
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [proposalDesc, setProposalDesc] = useState("");

  const run = async (tx: Parameters<typeof sendTransaction>[0], ok: string) => {
    try {
      await sendTransaction(tx);
      toast({ title: ok });
      proposal.refetch();
      power.refetch();
    } catch (e) {
      toast({
        title: "Transaction failed",
        description: e instanceof Error ? e.message : "Could not submit the transaction.",
        variant: "destructive",
      });
    }
  };

  const vote = (support: 0 | 1 | 2) => p && run(prepareCastVote(p.id, support), "Vote cast");
  const delegate = () => account && run(prepareSelfDelegate(account.address), "Voting power activated");
  const queueProposal = () => p && run(prepareQueue(p), "Proposal queued in the timelock");
  const executeProposal = () => p && run(prepareExecute(p), "Proposal executed — grants sent on-chain");

  const weightSum = Object.values(weights).reduce((s, w) => s + (Number(w) || 0), 0);
  const submitProposal = async () => {
    const entries = Object.entries(weights).filter(([, w]) => Number(w) > 0);
    if (!entries.length || weightSum !== 100 || !proposalDesc.trim()) return;
    try {
      const tx = await prepareProposeAllocation(
        entries.map(([addr]) => addr),
        entries.map(([, w]) => Math.round(Number(w) * 100)), // % → bps
        proposalDesc.trim(),
      );
      await run(tx, "Proposal created");
      setWeights({});
      setProposalDesc("");
    } catch (e) {
      toast({
        title: "Could not create proposal",
        description: e instanceof Error ? e.message : "Check the weights sum to 100%.",
        variant: "destructive",
      });
    }
  };

  const stat = "font-editorial text-[56px] leading-none tracking-[-0.02em] md:text-[72px]";
  const bar = "inline-flex items-center justify-between gap-6 bg-ed-brand px-6 py-4 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:opacity-60";
  const line = "inline-flex items-center px-0 py-2 text-[16px] text-ed-ink underline decoration-ed-line underline-offset-[5px] hover:decoration-ed-ink disabled:opacity-60";

  return (
    <SitePage>
      <PageHead
        folio="Grants"
        title={<>Chosen by the people<br />who hold C4C.</>}
        lede="Each round, holders who lock their C4C vote on how the grant pool is shared among vetted charities. One unit of lock power, one vote. The Foundation’s treasury can’t vote."
        photo={meeting}
        alt="A neighborhood meeting in a church hall; a woman raises her hand"
        caption="A show of hands, Thursday evening."
      >
        {!governanceConfigured && <p className="m-0 mt-6 font-editorial text-[20px] italic text-ed-brand">Launching soon, in counsel review.</p>}
      </PageHead>

      {/* Figures */}
      <section className={`${wrap} pb-20`}>
        <div className="grid border-y border-ed-ink md:grid-cols-3">
          <div className="border-ed-line py-8 md:border-r md:pr-8">
            <Folio>The grant pool</Folio>
            <p className={`m-0 mt-4 ${stat}`}>{fmtUsd(snap.data?.poolUsd)}</p>
            <p className="m-0 mt-3 text-[15px] text-ed-muted">
              To share in round {snap.data ? snap.data.currentEpoch + 1 : "—"}. Funded by fees, reserve interest and Cause-IP royalties.
            </p>
          </div>
          <div className="border-t border-ed-line py-8 md:border-r md:border-t-0 md:px-8">
            <Folio>Your voting power</Folio>
            {account ? (
              <>
                <p className={`m-0 mt-4 ${stat}`}>{power.data ? fmtCompact(Math.round(power.data.rawTokens)) : "—"}</p>
                <p className="m-0 mt-3 text-[15px] text-ed-muted">From locked C4C. Longer locks count more.</p>
                {power.data && power.data.rawTokens === 0 && (
                  <Link to="/lock" className="mt-4 inline-block text-[16px] font-medium text-ed-brand underline underline-offset-[5px]">Lock C4C to vote →</Link>
                )}
                {power.data && !power.data.delegated && (
                  <button onClick={delegate} disabled={isPending} className={`mt-5 ${bar}`}>Turn on your votes <span aria-hidden="true">→</span></button>
                )}
              </>
            ) : (
              <div className="mt-4">
                <p className="m-0 mb-5 text-[15px] text-ed-muted">Connect your wallet to see your voting power.</p>
                {thirdwebConfigured && (
                  <ConnectButton client={thirdwebClient} chain={govChain} chains={[govChain]} wallets={SITE_WALLETS} connectButton={{ label: "Connect wallet", style: { borderRadius: 0, background: "#2E4F3F", color: "#fff", fontWeight: 500 } }} />
                )}
              </div>
            )}
          </div>
          <div className="border-t border-ed-line py-8 md:border-t-0 md:pl-8">
            <Folio>How a round works</Folio>
            <ol className="m-0 mt-4 list-none p-0">
              {[
                "One unit of lock power, one vote.",
                `${snap.data ? `${Math.round(snap.data.votingPeriodSeconds / 86_400)} days` : "A fixed window"} to vote each round.`,
                "A passed vote waits in a timelock, then pays out on-chain.",
              ].map((t, i) => (
                <li key={t} className="flex gap-3 border-b border-ed-line py-2.5 text-[15px] text-[#3A352F] last:border-0">
                  <span className="font-editorial text-[18px] italic text-ed-brand">{i + 1}.</span>{t}
                </li>
              ))}
            </ol>
            {governanceConfigured && (
              <a href={govAddressUrl(GOV.governor)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-[15px] text-ed-ink underline underline-offset-4">
                The governor contract on Arbiscan <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* This round */}
      <section className={`${wrap} pb-20`}>
        <SectionTitle n="No. 01" title="This round" />
        {governanceConfigured && p ? (
          <div className="mt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <p className="m-0 max-w-[760px] font-editorial text-[30px] leading-[1.2]">{p.description}</p>
              <p className="m-0 text-[15px] text-ed-muted">
                <span className="font-editorial text-[20px] italic text-ed-brand">{PROPOSAL_STATE[p.state] ?? "Unknown"}</span>
                {" "}· voting ends {new Date(p.deadline * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>

            {p.allocation.length > 0 && (
              <div className="mt-10">
                <Folio>Proposed shares</Folio>
                <ul className="m-0 mt-3 list-none border-t border-ed-line p-0">
                  {p.allocation.map((a) => (
                    <li key={a.charity} className="grid items-center gap-x-6 gap-y-2 border-b border-ed-line py-4 md:grid-cols-[minmax(0,1fr)_240px_70px]">
                      <span className="break-all font-mono text-[13px] text-ed-ink">{a.charity}</span>
                      <span className="block h-[3px] w-full bg-ed-line"><span className="block h-full bg-ed-ink" style={{ width: `${a.weightBps / 100}%` }} /></span>
                      <span className="text-right font-editorial text-[24px]">{(a.weightBps / 100).toFixed(0)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-10 grid grid-cols-3 border-y border-ed-line">
              {[
                { label: "For", v: p.forVotes, c: "text-ed-brand" },
                { label: "Against", v: p.against, c: "text-destructive" },
                { label: "Abstain", v: p.abstain, c: "text-ed-muted" },
              ].map((t, i) => (
                <div key={t.label} className={`py-6 ${i ? "border-l border-ed-line pl-6" : ""}`}>
                  <p className={`m-0 font-editorial text-[48px] leading-none ${t.c}`}>{pct(t.v).toFixed(0)}%</p>
                  <p className="m-0 mt-2 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{t.label}</p>
                </div>
              ))}
            </div>

            <div className="mt-8">
              {!account ? (
                thirdwebConfigured && <ConnectButton client={thirdwebClient} chain={govChain} chains={[govChain]} wallets={SITE_WALLETS} connectButton={{ label: "Connect wallet to vote", style: { borderRadius: 0, background: "#2E4F3F", color: "#fff", fontWeight: 500 } }} />
              ) : p.hasVoted ? (
                <p className="m-0 font-editorial text-[22px] italic text-ed-brand">You’ve voted on this proposal.</p>
              ) : isActive ? (
                <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                  <button disabled={isPending} onClick={() => vote(1)} className={bar}>Vote for <span aria-hidden="true">→</span></button>
                  <button disabled={isPending} onClick={() => vote(0)} className={line}>Vote against</button>
                  <button disabled={isPending} onClick={() => vote(2)} className={line}>Abstain</button>
                </div>
              ) : (
                <p className="m-0 text-[15px] text-ed-muted">Voting is closed for this proposal.</p>
              )}
            </div>

            {account && (p.state === 4 || p.state === 5 || p.state === 7) && (
              <div className="mt-6 border-t border-ed-line pt-6">
                {p.state === 4 ? (
                  <button onClick={queueProposal} disabled={isPending} className={bar}>Queue the proposal <span aria-hidden="true">→</span></button>
                ) : p.state === 5 ? (
                  <button onClick={executeProposal} disabled={isPending} className={bar}>Pay out the grants <span aria-hidden="true">→</span></button>
                ) : (
                  <p className="m-0 font-editorial text-[22px] italic text-ed-brand">Executed: grants paid out on-chain.</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-8 border-b border-ed-line pb-10">
            <p className="m-0 font-editorial text-[32px] leading-[1.15]">
              {governanceConfigured ? "No proposal is open this round." : "Grant voting is launching soon."}
            </p>
            <p className="m-0 mt-3 max-w-[560px] text-[16px] text-ed-muted">
              {governanceConfigured
                ? "When someone proposes how to share the pool, it appears here to vote on."
                : "The grant contracts are in counsel review and testnet trials. Here’s how it will work."}
            </p>
          </div>
        )}
      </section>

      {/* Propose */}
      {governanceConfigured && account && (
        <section className={`${wrap} pb-20`}>
          <SectionTitle n="No. 02" title="Propose how to share the pool" />
          {approvedCharities.data && approvedCharities.data.length > 0 ? (
            <div className="mt-8 max-w-[860px]">
              <p className="m-0 mb-6 text-[16px] text-ed-muted">
                Give each charity a share of the pool; the shares must add up to 100%. A charity must be vetted by the fund admin, or the payout fails.
              </p>
              <ul className="m-0 list-none border-t border-ed-line p-0">
                {approvedCharities.data.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-4 border-b border-ed-line py-3">
                    <span className="font-editorial text-[22px]">{c.organization_name}</span>
                    <span className="flex items-baseline gap-1">
                      <input type="number" min="0" max="100" value={weights[c.wallet_address] ?? ""}
                        onChange={(e) => setWeights({ ...weights, [c.wallet_address]: e.target.value })} placeholder="0"
                        aria-label={`Share for ${c.organization_name}`}
                        className="w-20 border-0 border-b border-ed-ink/60 bg-transparent py-1 text-right font-editorial text-[24px] outline-none focus:border-ed-brand" />
                      <span className="font-editorial text-[22px] text-ed-muted">%</span>
                    </span>
                  </li>
                ))}
              </ul>
              <label className="mt-8 block">
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Summary</span>
                <input value={proposalDesc} onChange={(e) => setProposalDesc(e.target.value)} placeholder="Round 1 grants"
                  className="mt-1 h-11 w-full border-0 border-b border-ed-ink/60 bg-transparent text-[17px] outline-none focus:border-ed-brand" />
              </label>
              <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
                <span className={`font-editorial text-[24px] italic ${weightSum === 100 ? "text-ed-brand" : "text-ed-muted"}`}>Total {weightSum}%</span>
                <button onClick={submitProposal} disabled={isPending || weightSum !== 100 || !proposalDesc.trim()} className={bar}>Create the proposal <span aria-hidden="true">→</span></button>
              </div>
            </div>
          ) : (
            <p className="m-0 mt-8 text-[16px] text-ed-muted">No approved charities yet. The fund admin vets charities before they can receive grants.</p>
          )}
        </section>
      )}

      {/* How it works */}
      <section className={`${wrap} pb-24`}>
        <SectionTitle n={governanceConfigured && account ? "No. 03" : "No. 02"} title="How grants work" />
        <div className="mt-10 grid gap-10 md:grid-cols-4 md:gap-8">
          {MODEL.map((m, i) => (
            <article key={m.title} className="border-t border-ed-line pt-5">
              <span className="font-editorial text-[22px] italic text-ed-brand">{["I.", "II.", "III.", "IV."][i] ?? `${i + 1}.`}</span>
              <h3 className="m-0 mt-2 font-editorial text-[28px] leading-[1.1]">{m.title}</h3>
              <p className="m-0 mt-3 text-[15px] leading-[1.65] text-[#3A352F]">{m.body}</p>
            </article>
          ))}
        </div>
        <LegalDisclaimer context="governance" className="mt-14 max-w-3xl" />
      </section>
    </SitePage>
  );
};

export default Govern;
