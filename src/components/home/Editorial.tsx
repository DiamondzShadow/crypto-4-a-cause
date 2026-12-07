// The homepage as a magazine (owner-approved Figma, 2026-12-06): a cover photograph with the headline set into it, an
// opening essay, three ways to give told through photographs, a feature for charities, and grants. Photographs are
// generated (Kinfolk/Apartamento direction) and say so in the colophon.
import { Link } from "react-router-dom";
import { ArrowLink, Folio, Hairline, Plate, wrap } from "@/components/site/editorial";
import table from "@/assets/photos/table.webp";
import letter from "@/assets/photos/letter.webp";
import ledger from "@/assets/photos/ledger.webp";
import soil from "@/assets/photos/soil.webp";
import crate from "@/assets/photos/crate.webp";
import door from "@/assets/photos/door.webp";
import classroom from "@/assets/photos/classroom.webp";

export const HomeCover = () => (
  <section className="relative isolate min-h-[640px] overflow-hidden bg-ed-ink md:min-h-[860px]" aria-label="Crypto 4 A Cause">
    <img src={table} alt="Hands passing a bowl of soup across a long table in a community kitchen" fetchPriority="high" className="absolute inset-0 -z-10 h-full w-full object-cover" />
    <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(13,10,8,0.45)_0%,rgba(13,10,8,0)_22%,rgba(13,10,8,0)_45%,rgba(13,10,8,0.66)_100%)]" />
    <div className={`${wrap} flex min-h-[540px] flex-col justify-end pb-12 md:min-h-[760px] md:pb-16`}>
      <div className="flex flex-wrap items-end justify-between gap-8">
        <div className="max-w-[900px]">
          <h1 className="m-0 font-editorial text-[56px] leading-[0.92] tracking-[-0.02em] text-white sm:text-[88px] md:text-[128px]">
            Give to causes<br />you can check<br />for yourself.
          </h1>
          <ArrowLink to="/donate" light className="mt-8">Choose a charity</ArrowLink>
        </div>
        <p className="m-0 max-w-[340px] font-editorial text-[17px] italic leading-[1.45] text-[#F1ECE3]">
          Supper at a community kitchen. On this platform, every gift waits under the charity’s own wallet until the
          charity claims it.
        </p>
      </div>
    </div>
  </section>
);

export const HomeEssay = () => (
  <section className={`${wrap} grid gap-12 py-20 md:grid-cols-12 md:gap-8 md:py-28`}>
    <div className="md:col-span-3">
      <Folio>No. 01 — On giving directly</Folio>
      <p className="m-0 mt-4 flex items-start font-editorial text-[120px] leading-[0.9] tracking-[-0.04em] text-ed-ink md:text-[168px]">
        97.5<span className="mt-3 font-editorial text-[56px] italic text-ed-brand md:text-[72px]">%</span>
      </p>
      <p className="m-0 mt-5 max-w-[280px] font-editorial text-[19px] italic leading-[1.4] text-ed-muted">
        of every USDC and Bitcoin gift reaches the charity. Gifts in C4C arrive whole.
      </p>
    </div>
    <div className="md:col-span-5 md:col-start-5">
      <p className="m-0 font-editorial text-[30px] leading-[1.28] text-ed-ink md:text-[34px]">
        <span className="italic text-ed-brand">A</span> gift should travel the way a letter does: from your hand to
        theirs, sealed, with nothing taken out on the way that you didn’t agree to.
      </p>
      <p className="m-0 mt-8 max-w-[440px] text-[17px] leading-[1.7] text-[#3A352F]">
        Every charity here proves its wallet and its paperwork before it can receive anything. US charities are checked
        against the IRS list of tax-exempt organizations. Your gift then waits under the charity’s wallet until the
        charity claims it, and the 2.5% that runs the platform is taken only at that moment.
      </p>
      <p className="m-0 mt-5 max-w-[440px] text-[17px] leading-[1.7] text-[#3A352F]">We never hold the money. Neither does anyone else.</p>
    </div>
    <Plate src={letter} alt="A woman reading a handwritten letter by a window" caption="A letter, read twice." className="md:col-span-3 md:col-start-10" imgClass="aspect-[4/5]" />
  </section>
);

const WAYS = [
  { img: ledger, alt: "An open ledger, a fountain pen and tied envelopes on linen", n: "I.", title: "USDC", body: "Waits in a public contract under the charity’s wallet. The charity receives 97.5% when it claims, or 98% with a million C4C locked.", offset: "md:mt-10", ratio: "aspect-square" },
  { img: soil, alt: "An elder hands a seedling in soil to a child in a community garden", n: "II.", title: "Bitcoin, two ways", body: "From any wallet, exchange or Cash App. The charity chooses: kept as Bitcoin in its own two-key vault, or converted to dollars on arrival. 2.5% supports the platform either way.", offset: "md:mt-32", ratio: "aspect-[4/5]" },
  { img: crate, alt: "A young man carries a crate of vegetables through a food bank", n: "III.", title: "C4C", body: "Our community token goes straight to the charity’s wallet, with no fee taken at all.", offset: "", ratio: "aspect-[4/5]" },
];

export const HomeWays = () => (
  <section className={`${wrap} pb-24 md:pb-32`}>
    <Hairline className="mb-8" />
    <Folio>No. 02</Folio>
    <h2 className="m-0 mt-3 font-editorial text-[48px] leading-[1] tracking-[-0.01em] md:text-[72px]">Three ways to give</h2>
    <div className="mt-10 grid gap-14 md:grid-cols-3 md:gap-12">
      {WAYS.map((w) => (
        <article key={w.title} className={w.offset}>
          <img src={w.img} alt={w.alt} loading="lazy" className={`block w-full object-cover ${w.ratio}`} />
          <div className="mt-6 grid grid-cols-[34px_1fr] gap-x-2">
            <span className="font-editorial text-[22px] italic text-ed-brand">{w.n}</span>
            <h3 className="m-0 font-editorial text-[30px] leading-[1.1]">{w.title}</h3>
            <p className="col-start-2 m-0 mt-3 max-w-[330px] text-[16px] leading-[1.65] text-[#3A352F]">{w.body}</p>
          </div>
        </article>
      ))}
    </div>
  </section>
);

const CHECKS = ["Your payout wallet, proven by signature", "Business verification with Sumsub", "US charities: listed by the IRS as tax-exempt", "Approved by our reviewer"];

export const HomeForCharities = () => (
  <section className="grid gap-12 pb-24 md:grid-cols-12 md:gap-8 md:pb-32" id="how-it-works">
    <Plate src={door} alt="The green door of a neighborhood clinic in morning light" caption="A clinic door, early morning." className="md:col-span-6 [&>figcaption]:px-6 md:[&>figcaption]:pl-[13%]" imgClass="aspect-[3/4] md:aspect-auto md:h-[1000px]" />
    <div className="px-6 md:col-span-5 md:col-start-8 md:px-0 md:pr-[13%] md:pt-10">
      <Folio>No. 03 — For charities</Folio>
      <h2 className="m-0 mt-4 font-editorial text-[52px] leading-[0.98] tracking-[-0.01em] md:text-[76px]">Only your wallet<br />can claim it.</h2>
      <p className="m-0 mt-8 max-w-[440px] text-[17px] leading-[1.7] text-[#3A352F]">
        Listing is free. Donations wait for you in a public contract, and you claim them when you’re ready. You sign; we
        pay the network fee. Bitcoin can stay Bitcoin, in a vault only your key and ours can open together.
      </p>
      <ul className="m-0 mt-10 list-none p-0">
        {CHECKS.map((c) => (
          <li key={c} className="border-t border-ed-line py-4 font-editorial text-[21px] text-ed-ink last:border-b">{c}</li>
        ))}
      </ul>
      <ArrowLink to="/apply" className="mt-10">Apply to be listed</ArrowLink>
    </div>
  </section>
);

export const HomeGrants = () => (
  <section className={`${wrap} grid gap-12 pb-24 md:grid-cols-12 md:gap-8 md:pb-32`}>
    <div className="md:col-span-6 md:pt-10">
      <Folio>No. 04 — Grants</Folio>
      <h2 className="m-0 mt-4 font-editorial text-[48px] leading-[1] tracking-[-0.01em] md:text-[64px]">Chosen by the people<br />who hold C4C.</h2>
      <p className="m-0 mt-8 max-w-[520px] text-[17px] leading-[1.7] text-[#3A352F]">
        Each round, holders who lock their C4C vote on how a pool of USDC is shared among listed charities. One locked
        C4C, one vote. The Foundation’s own treasury is barred from voting.
      </p>
      <div className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
        <ArrowLink to="/lock">Lock C4C and vote</ArrowLink>
        <Link to="/govern" className="text-[17px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">See the current round</Link>
      </div>
    </div>
    <Plate src={classroom} alt="Children's drawings pinned along a classroom wall in sunlight" caption="Drawings from a classroom a grant could fund." className="md:col-span-4 md:col-start-9" imgClass="aspect-[3/4]" />
  </section>
);
