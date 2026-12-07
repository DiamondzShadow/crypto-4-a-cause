// Editorial building blocks for the Kinfolk/Apartamento layout (owner-approved Figma, 2026-12-06).
import { Link } from "react-router-dom";
import { smallCaps } from "./SiteHeader";

/** A section folio, e.g. "No. 02 — For charities". */
export const Folio = ({ children, className = "", light = false }: { children: React.ReactNode; className?: string; light?: boolean }) => (
  <p className={`m-0 ${smallCaps} ${light ? "text-white/85" : "text-ed-muted"} ${className}`}>{children}</p>
);

export const Hairline = ({ dark = false, className = "" }: { dark?: boolean; className?: string }) => (
  <hr className={`m-0 border-0 border-t ${dark ? "border-ed-ink" : "border-ed-line"} ${className}`} />
);

/** A photograph with an italic caption under it. */
export const Plate = ({ src, alt, caption, className = "", imgClass = "" }: { src: string; alt: string; caption?: string; className?: string; imgClass?: string }) => (
  <figure className={`m-0 ${className}`}>
    <img src={src} alt={alt} loading="lazy" decoding="async" className={`block h-full w-full object-cover ${imgClass}`} />
    {caption && <figcaption className="mt-3 font-editorial text-[16px] italic text-ed-muted">{caption}</figcaption>}
  </figure>
);

/** An underlined text link with an arrow, the site's quiet call to action. */
export const ArrowLink = ({ to, children, light = false, className = "" }: { to: string; children: React.ReactNode; light?: boolean; className?: string }) => (
  <Link to={to} className={`inline-flex items-center gap-2 text-[17px] font-medium underline decoration-1 underline-offset-[5px] ${light ? "text-white" : "text-ed-brand"} ${className}`}>
    {children} <span aria-hidden="true">→</span>
  </Link>
);

/** Page width and outer margins shared by every section. */
export const wrap = "mx-auto max-w-[1440px] px-6 md:px-[6.6%]";

/** A page's opening: folio, serif title, lede, and an optional photograph on the right. */
export const PageHead = ({ folio, title, lede, photo, alt = "", caption, children }: {
  folio: string; title: React.ReactNode; lede?: React.ReactNode; photo?: string; alt?: string; caption?: string; children?: React.ReactNode;
}) => (
  <section className={`${wrap} grid gap-10 pb-12 pt-14 md:grid-cols-12 md:gap-8 md:pb-16 md:pt-24`}>
    <div className={photo ? "md:col-span-7" : "md:col-span-10"}>
      <Folio>{folio}</Folio>
      <h1 className="m-0 mt-4 font-editorial text-[52px] leading-[0.98] tracking-[-0.02em] md:text-[88px]">{title}</h1>
      {lede && <div className="m-0 mt-6 max-w-[580px] text-[18px] leading-[1.65] text-[#3A352F]">{lede}</div>}
      {children}
    </div>
    {photo && <Plate src={photo} alt={alt} caption={caption} className="md:col-span-4 md:col-start-9" imgClass="aspect-[4/5]" />}
  </section>
);

/** A numbered section heading inside a page: "No. 02" over a serif title, on an ink rule. */
export const SectionTitle = ({ n, title, aside, className = "" }: { n?: string; title: React.ReactNode; aside?: React.ReactNode; className?: string }) => (
  <div className={`flex flex-wrap items-end justify-between gap-4 border-t border-ed-ink pt-5 ${className}`}>
    <div>
      {n && <Folio>{n}</Folio>}
      <h2 className="m-0 mt-2 font-editorial text-[36px] leading-[1.05] tracking-[-0.01em] md:text-[44px]">{title}</h2>
    </div>
    {aside}
  </div>
);
