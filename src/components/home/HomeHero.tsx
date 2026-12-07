import { Link } from "react-router-dom";
import { btnGhost, btnPrimary } from "@/components/site/SiteHeader";

const HomeHero = () => (
  <section className="px-6 pb-16 pt-16 md:px-8 md:pt-20">
    <div className="mx-auto flex max-w-[1200px] flex-wrap items-start gap-14">
      <div className="flex min-w-0 flex-[1_1_540px] flex-col gap-7">
        <h1 className="m-0 font-editorial text-5xl leading-[1.02] tracking-[-0.025em] md:text-[68px]">
          Give straight to charities you can check.
        </h1>
        <p className="m-0 max-w-[580px] text-lg leading-relaxed text-ed-ink/80">
          Every charity here proved it controls its wallet and passed business verification. Your gift goes from your
          wallet to theirs in one transaction, and anyone can see it arrive.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-none border-[1.5px] border-ed-brand bg-ed-surface p-5">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-ed-accent">For donors</p>
            <h2 className="m-0 font-editorial text-[22px]">Give to a verified charity</h2>
            <p className="m-0 text-sm leading-relaxed text-ed-muted">USDC or C4C on Arbitrum, for the charity's own wallet. No account needed.</p>
            <Link to="/donate" className={`${btnPrimary} mt-2 self-start`}>Find a charity</Link>
          </div>
          <div className="flex flex-col gap-2 rounded-none border border-ed-line bg-ed-surface p-5">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-ed-muted">For charities</p>
            <h2 className="m-0 font-editorial text-[22px]">Receive crypto donations</h2>
            <p className="m-0 text-sm leading-relaxed text-ed-muted">Free to list. Prove your wallet, pass business verification, and donors can find you.</p>
            <Link to="/apply" className={`${btnGhost} mt-2 self-start`}>List your charity</Link>
          </div>
        </div>
      </div>
      <aside aria-label="Example donation" className="flex min-w-0 flex-[1_1_400px] flex-col gap-5 rounded-none border border-ed-line bg-ed-surface p-6">
        <div className="flex items-center justify-between">
          <p className="m-0 font-editorial text-xl">A $100 USDC donation</p>
          <span className="rounded-full border border-ed-line px-2.5 py-1 text-xs text-ed-muted">Example</span>
        </div>
        <dl className="m-0 grid grid-cols-2 gap-y-4 border-y border-ed-line py-4 text-sm">
          <dt className="text-ed-muted">To the charity</dt>
          <dd className="m-0 text-right font-editorial text-[36px] leading-[1.05] text-ed-accent">$97.50</dd>
          <dt className="text-ed-muted">Platform fee (2.5%)</dt>
          <dd className="m-0 text-right font-editorial text-[24px] leading-tight">$2.50</dd>
          <dt className="text-ed-muted">Transactions to sign</dt>
          <dd className="m-0 text-right font-semibold">1 (plus a USDC approval)</dd>
          <dt className="text-ed-muted">Held by the platform</dt>
          <dd className="m-0 text-right font-semibold">Never</dd>
        </dl>
        <div className="flex h-2 overflow-hidden rounded-full bg-ed-surface2" aria-hidden="true">
          <div className="w-[97.5%] bg-ed-accent" />
          <div className="w-[2.5%] bg-[#C99A2E]" />
        </div>
        <p className="m-0 text-[13px] leading-relaxed text-ed-muted">
          Both amounts are shown before you sign. Gifts in C4C carry no platform fee.
        </p>
      </aside>
    </div>
  </section>
);

export default HomeHero;
