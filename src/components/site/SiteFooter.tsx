import { Link } from "react-router-dom";

const LEGAL = [
  ["Terms", "/legal/terms"],
  ["How donations work", "/legal/donations"],
  ["C4C disclosure", "/legal/c4c"],
  ["Charity agreement", "/legal/charities"],
  ["Privacy", "/legal/privacy"],
] as const;

/** Colophon: a hairline, the facts in small type, the legal links. */
const SiteFooter = () => (
  <footer className="bg-ed-bg">
    <div className="mx-auto max-w-[1440px] px-6 pb-14 md:px-[6.6%]">
      <div className="grid gap-8 border-t border-ed-ink pt-5 md:grid-cols-[minmax(0,760px)_1fr]">
        <p className="m-0 text-[13px] leading-[1.6] text-ed-muted">
          Crypto 4 A Cause is operated by Crypto 4 A Cause Foundation, a C corporation, not a registered charity. The 2.5%
          platform fee is its revenue; payments to it are not tax-deductible. Donations wait under each charity’s own wallet
          until it claims them, and charities issue their own acknowledgments. C4C carries voting rights and platform
          benefits only, with no share of fees, revenue or profits. Photographs are generated.
        </p>
        <nav aria-label="Legal" className="flex flex-wrap content-start gap-x-5 gap-y-2 text-[13px] md:justify-end">
          {LEGAL.map(([label, to]) => (
            <Link key={to} to={to} className="text-ed-ink no-underline hover:underline">{label}</Link>
          ))}
        </nav>
      </div>
    </div>
  </footer>
);

export default SiteFooter;
