// Shared editorial building blocks for the homepage's record sections (Kinfolk/Apartamento direction, 2026-12-06).
import { smallCaps } from "@/components/site/SiteHeader";

export const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <p className={`m-0 ${smallCaps} text-ed-muted`}>{children}</p>
);

export const Section = ({ id, children, className = "" }: { id?: string; children: React.ReactNode; className?: string }) => (
  <section id={id} className={`px-6 py-20 md:px-[6.6%] md:py-28 ${className}`}>
    <div className="mx-auto flex max-w-[1248px] flex-col gap-12 border-t border-ed-line pt-8">{children}</div>
  </section>
);

export const SectionHead = ({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) => (
  <div className="flex max-w-[760px] flex-col gap-4">
    <Eyebrow>{eyebrow}</Eyebrow>
    <h2 className="m-0 font-editorial text-[44px] leading-[1.02] tracking-[-0.01em] md:text-[64px]">{title}</h2>
    {children && <p className="m-0 max-w-[600px] text-[17px] leading-[1.65] text-ed-muted">{children}</p>}
  </div>
);

/** A column under a hairline rule. */
export const RuleCol = ({ title, children, kicker }: { title: string; children: React.ReactNode; kicker?: string }) => (
  <div className="flex flex-col gap-2 border-t border-ed-line pt-4">
    {kicker && <span className="font-editorial text-[22px] italic text-ed-brand">{kicker}</span>}
    <h3 className="m-0 font-editorial text-[26px] leading-snug">{title}</h3>
    <div className="text-[16px] leading-[1.65] text-ed-muted">{children}</div>
  </div>
);
