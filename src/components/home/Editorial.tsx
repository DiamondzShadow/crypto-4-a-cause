// The homepage's grants feature (owner-approved Figma, 2026-12-06). The cover, essay, three ways and "For charities" are
// the Onyx design now (components/onyx/C4COnyx.tsx). Photographs are generated and say so in the colophon.
import { Link } from "react-router-dom";
import { ArrowLink, Folio, Plate, wrap } from "@/components/site/editorial";
import classroom from "@/assets/photos/classroom.webp";

export const HomeGrants = () => (
  <section className={`${wrap} grid gap-12 pb-24 md:grid-cols-12 md:gap-8 md:pb-32`}>
    <div className="md:col-span-6 md:pt-10">
      <Folio>Grants</Folio>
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
