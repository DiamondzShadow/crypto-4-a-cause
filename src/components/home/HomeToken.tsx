import { Link } from "react-router-dom";
import { FOUNDER_TIERS } from "@/lib/contracts";
import { btnGhost, btnPrimary } from "@/components/site/SiteHeader";
import { RuleCol, Section, SectionHead } from "./ui";

const POINTS = [
  { title: "No fee in C4C", body: "Gifts in C4C skip the 2.5% platform fee." },
  { title: "A vote on the endowment", body: "Locked C4C directs which charities the endowment's interest funds." },
  { title: "Longer lock, louder voice", body: "Voting power is the amount × (1 + lock time ÷ one year), so a one-year lock counts double." },
  { title: "Fixed supply", body: "Capped at 10 billion. No more can be created." },
];

export const HomeToken = () => (
  <Section id="token">
    <div className="flex flex-wrap items-end justify-between gap-6">
      <SectionHead eyebrow="The C4C token" title="Give with it. Vote with it.">
        C4C is how the community steers Crypto 4 a Cause. It gives voting power and platform benefits, not a share of
        fees or profits.
      </SectionHead>
      <Link to="/lock" className={btnPrimary}>Lock C4C</Link>
    </div>
    <div className="grid gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-4">
      {POINTS.map((p) => <RuleCol key={p.title} title={p.title}>{p.body}</RuleCol>)}
    </div>
  </Section>
);

export const HomeFounders = () => (
  <Section>
    <div className="flex flex-wrap gap-12">
      <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-5">
        <SectionHead eyebrow="Founder Pass" title="70 passes for the people who were here first.">
          One for each edition of the 2023 collections, minted once and capped forever. Deposit yours with a lock for 25%
          more voting power.
        </SectionHead>
        <Link to="/founders" className={`${btnGhost} self-start`}>See the passes</Link>
      </div>
      <dl className="m-0 grid min-w-0 flex-[1_1_380px] grid-cols-2 self-start rounded-none border border-ed-line bg-ed-surface">
        {FOUNDER_TIERS.map((t, k) => (
          <div key={t.name} className={`flex flex-col gap-1 p-6 ${k % 2 === 1 ? "border-l border-ed-line" : ""} ${k > 1 ? "border-t border-ed-line" : ""}`}>
            <dd className="m-0 font-display text-[34px] leading-none">{t.count}</dd>
            <dt className="text-sm text-ed-muted">{t.name}</dt>
          </div>
        ))}
      </dl>
    </div>
  </Section>
);
