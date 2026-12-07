// The checkable parts of the homepage: live numbers, how vetting works, the endowment, every contract, FAQ.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useReserve } from "@/hooks/useReserve";
import { ARB_C4C, ARB_GOVERNANCE, C4C_ADDRESS, C4C_LOCK, CHARITY_CLAIMS, FOUNDER_PASS, STRATEGIC_RESERVE } from "@/lib/addresses";
import { RuleCol, Section, SectionHead } from "./ui";

const usd = (n: number | null | undefined, digits = 0) =>
  n == null ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** Live figures in a divided strip, each from a source the visitor can open. */
export const HomeStats = () => {
  const stats = useQuery({ queryKey: ["home-stats"], queryFn: api.stats, staleTime: 60_000 });
  const reserve = useReserve();
  const s = stats.data;
  const r = reserve.data;
  const items = [
    { value: s ? String(s.charities) : "—", label: "Charities approved", note: "Passed all four checks" },
    { value: typeof s?.donations_confirmed === "number" ? String(s.donations_confirmed) : "—", label: "Donations confirmed", note: "Each checked on-chain" },
    { value: s ? usd(s.granted_usd, 2) : "—", label: "Given in USDC", note: "Confirmed, to charities" },
    { value: r ? usd(r.principalUsd) : "—", label: "Endowment principal", note: "Read live from the contract", href: STRATEGIC_RESERVE ? `https://arbiscan.io/address/${STRATEGIC_RESERVE}` : undefined },
  ];
  return (
    <section aria-label="Live figures" className="px-6 pb-8 md:px-[6.6%]">
      <div className="mx-auto max-w-[1248px]">
        <div className="grid border-y border-ed-line sm:grid-cols-2 lg:grid-cols-4">
          {items.map((i, k) => (
            <div key={i.label} className={`flex flex-col gap-1 border-ed-line py-6 lg:px-6 lg:first:pl-0 ${k > 0 ? "lg:border-l" : ""} ${k > 0 ? "border-t sm:border-t-0" : ""} ${k > 1 ? "sm:border-t lg:border-t-0" : ""}`}>
              <p className="m-0 font-editorial text-[56px] leading-none tracking-[-0.02em]">{i.value}</p>
              <p className="mb-0 mt-2 text-sm font-semibold">{i.label}</p>
              <p className="m-0 text-[13px] text-ed-muted">
                {i.note}
                {i.href && (
                  <>
                    {" · "}
                    <a href={i.href} target="_blank" rel="noopener noreferrer" className="text-ed-muted underline decoration-ed-line underline-offset-2">see it</a>
                  </>
                )}
              </p>
            </div>
          ))}
        </div>
        <p className="mb-0 mt-3 text-[13px] text-ed-muted">Figures update as they happen. A zero means it hasn't happened yet.</p>
      </div>
    </section>
  );
};

const VETTING = [
  {
    title: "The charity applies itself",
    body: "Its own representative signs up, gives the organization's registration, address and mission, and accepts the Charity Listing Agreement. Nobody is listed without asking to be.",
  },
  {
    title: "It proves it controls the payout wallet",
    body: "The wallet that will receive donations signs a one-time message. Our server checks the signature, so donations can only be pointed at a wallet the charity actually holds.",
  },
  {
    title: "Its business is verified",
    body: "Sumsub, an identity verification company, checks the organization's registration documents and the people who own and run it, and screens them against sanctions and watch lists.",
  },
  {
    title: "Our team reviews it",
    body: "A reviewer approves the application only after both checks pass. The server refuses an approval while either check is missing.",
  },
];

export const HomeVetting = () => (
  <Section id="how-it-works">
    <SectionHead eyebrow="How a charity gets listed" title="Four checks before anyone can give to it.">
      Once listed, a charity receives gifts on Arbitrum at its verified wallet: C4C straight to it, USDC held in a public
      contract that only that wallet can claim from. We never hold a gift, and our server confirms it on-chain before it counts.
    </SectionHead>
    <div className="grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-4">
      {VETTING.map((v, i) => (
        <RuleCol key={v.title} kicker={String(i + 1).padStart(2, "0")} title={v.title}>{v.body}</RuleCol>
      ))}
    </div>
    <p className="m-0 text-[15px] text-ed-muted">
      A charity can ask to be removed at any time, and we remove listings that fail a check or mislead donors.{" "}
      <Link to="/legal/charities" className="text-ed-ink underline decoration-ed-line underline-offset-4">Charity Listing Agreement</Link>
    </p>
  </Section>
);

export const HomeEndowment = () => {
  const reserve = useReserve();
  const r = reserve.data;
  const rows = [
    { label: "Principal (stays invested)", value: r ? usd(r.principalUsd) : "—" },
    { label: "Total held, with interest", value: r ? usd(r.totalUsd) : "—" },
    { label: "Interest ready for charities", value: r ? usd(r.distributableUsd, 2) : "—" },
    { label: "Interest granted, last 30 days", value: r ? usd(r.grantedYield30dUsd, 2) : "—" },
  ];
  return (
    <Section id="endowment">
      <div className="flex flex-wrap gap-12">
        <div className="flex min-w-0 flex-[1_1_460px] flex-col gap-5">
          <SectionHead eyebrow="The endowment" title="Give once, fund causes every year." />
          <p className="m-0 text-[17px] leading-relaxed text-ed-muted">
            The endowment is a contract on Arbitrum that holds USDC and lends it through{" "}
            {r && r.vaults.length > 0 ? r.vaults.map((v) => v.name).join(" and ") : "an interest vault the Foundation's Safe selects"}. It pays charities only what it
            holds above the principal, so the interest goes out and the principal stays. C4C holders who lock their tokens choose which
            charities receive it. The admin Safe can lower the recorded principal only to account for a loss in a lending vault.
          </p>
          {r?.isEmpty && (
            <p className="m-0 border-l-2 border-ed-brand pl-4 font-editorial text-[18px] italic text-ed-muted">
              The endowment contract is live but hasn't been funded yet, so every figure here reads zero. They update on their own once it is.
            </p>
          )}
          {STRATEGIC_RESERVE && <p className="m-0 break-all text-sm text-ed-muted">
            Contract{" "}
            <a href={`https://arbiscan.io/address/${STRATEGIC_RESERVE}`} target="_blank" rel="noopener noreferrer" className="font-mono text-ed-ink underline decoration-ed-line underline-offset-2">{STRATEGIC_RESERVE}</a>
          </p>}
        </div>
        <dl className="m-0 min-w-0 flex-[1_1_400px] self-start border-t border-ed-ink">
          {rows.map((row, k) => (
            <div key={row.label} className={`flex items-baseline justify-between gap-4 px-6 py-5 ${k > 0 ? "border-t border-ed-line" : ""}`}>
              <dt className="text-[15px] text-ed-muted">{row.label}</dt>
              <dd className="m-0 font-editorial text-[36px] leading-[1.05]">{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
};

const CONTRACTS: { name: string; what: string; chain: "Polygon" | "Arbitrum"; address: string; source?: string }[] = [
  ...(CHARITY_CLAIMS ? [{ name: "Charity claims", what: "Holds USDC gifts under each charity's wallet until the charity claims them; on claim pays 2.5% to the platform (2% if the charity has 1,000,000 C4C locked)", chain: "Arbitrum" as const, address: CHARITY_CLAIMS }] : []),
  ...(STRATEGIC_RESERVE ? [{ name: "Endowment", what: "Holds the endowment's USDC; pays out interest only", chain: "Arbitrum" as const, address: STRATEGIC_RESERVE }] : []),
  ...(ARB_GOVERNANCE.governor ? [{ name: "Grant governor", what: "Holders of locked C4C vote each epoch on how the grant pool is split among vetted charities", chain: "Arbitrum" as const, address: ARB_GOVERNANCE.governor }] : []),
  ...(ARB_GOVERNANCE.pool ? [{ name: "Grant pool", what: "Holds the grant USDC; pays out only after a vote passes and a 2-day timelock", chain: "Arbitrum" as const, address: ARB_GOVERNANCE.pool }] : []),
  { name: "C4C (original)", what: "The C4C held today, used for fee-free gifts", chain: "Polygon", address: C4C_ADDRESS, source: "Standard thirdweb token contract (2023)" },
  { name: "C4C", what: "The new C4C: capped at 10 billion, claimable one for one by original holders", chain: "Arbitrum", address: ARB_C4C },
  { name: "C4C lock", what: "Turns locked C4C into voting power; no admin, no payouts", chain: "Arbitrum", address: C4C_LOCK },
  { name: "Founder Pass", what: "The 70 founder NFTs; no more can be made", chain: "Arbitrum", address: FOUNDER_PASS },
  { name: "Treasury", what: "Multi-owner Safe that receives the platform fee and administers C4C", chain: "Arbitrum", address: "0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363" },
];

export const HomeContracts = () => (
  <Section id="contracts">
    <SectionHead eyebrow="Check it yourself" title="Every contract, in the open.">
      The source code of every contract we deployed is verified on Sourcify, so anyone can read exactly what it does. The
      treasury is a standard Safe multi-owner wallet.
    </SectionHead>
    <div className="overflow-x-auto border-t border-ed-ink">
      <table className="w-full min-w-[900px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-ed-line text-xs uppercase tracking-[0.08em] text-ed-muted">
            <th scope="col" className="py-3 pl-0 pr-5 font-semibold">Contract</th>
            <th scope="col" className="px-5 py-3 font-semibold">What it does</th>
            <th scope="col" className="px-5 py-3 font-semibold">Network</th>
            <th scope="col" className="px-5 py-3 font-semibold">Address</th>
            <th scope="col" className="px-5 py-3 font-semibold">Source</th>
          </tr>
        </thead>
        <tbody>
          {CONTRACTS.map((c) => (
            <tr key={c.address + c.name} className="border-b border-ed-line align-top last:border-0">
              <th scope="row" className="py-4 pl-0 pr-5 font-editorial text-[20px] font-normal">{c.name}</th>
              <td className="px-5 py-4 text-ed-muted">{c.what}</td>
              <td className="px-5 py-4">{c.chain}</td>
              <td className="px-5 py-4">
                <a
                  href={`https://${c.chain === "Polygon" ? "polygonscan.com" : "arbiscan.io"}/address/${c.address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-mono text-xs text-ed-ink underline decoration-ed-line underline-offset-2"
                >
                  {c.address}
                </a>
              </td>
              <td className="px-5 py-4 text-ed-muted">
                {c.source ?? (
                  <a
                    href={`https://repo.sourcify.dev/${c.chain === "Polygon" ? 137 : 42161}/${c.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-editorial text-[16px] italic text-ed-brand underline decoration-ed-line underline-offset-4"
                  >
                    Verified on Sourcify
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </Section>
);

const FAQ = [
  {
    q: "Is my donation tax deductible?",
    a: "That depends on the charity's legal status and where you pay tax. The charity, not Crypto 4 a Cause, issues donation acknowledgments. The 2.5% platform fee is not a gift to the charity: it goes to Crypto 4 A Cause Foundation, a for-profit company (a C corporation, not a registered charity), and is not tax-deductible. Ask a tax adviser.",
  },
  {
    q: "What does the 2.5% fee pay for?",
    a: "Running the platform: the business verification of every charity, the servers, and confirming each donation on-chain. It applies to USDC gifts only, is shown before you sign, and goes to the treasury Safe listed above. Gifts in C4C carry no fee.",
  },
  {
    q: "Can a donation be refunded?",
    a: "No. Blockchain payments are final and go straight to the charity, so we can't reverse them. Check the charity and the amount before you sign.",
  },
  {
    q: "I hold the original C4C on Polygon. What happens to it?",
    a: "You'll be able to claim the new C4C on Arbitrum one for one, from a snapshot of every Polygon balance. Claiming opens on a date announced here; keep your Polygon C4C in your wallet until then.",
  },
  {
    q: "Is C4C an investment?",
    a: "No. C4C gives voting power when locked and platform benefits. It carries no share of fees, revenue or profits, and no claim on the endowment. Its market price can go to zero.",
  },
];

export const HomeFaq = () => (
  <Section id="faq">
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <SectionHead eyebrow="Questions" title="Straight answers.">
        The full details are in the <Link to="/legal/donations" className="text-ed-ink underline decoration-ed-line underline-offset-4">donation and fee disclosure</Link> and
        the <Link to="/legal/c4c" className="text-ed-ink underline decoration-ed-line underline-offset-4">C4C disclosure</Link>.
      </SectionHead>
      <div className="border-t border-ed-ink/80">
        {FAQ.map((f) => (
          <details key={f.q} className="group border-b border-ed-line py-5">
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <span className="flex items-center justify-between gap-4 font-editorial text-xl">
                {f.q}
                <span aria-hidden="true" className="font-sans text-xl text-ed-muted transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mb-0 mt-3 max-w-[680px] leading-relaxed text-ed-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </div>
  </Section>
);
