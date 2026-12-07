
type Context = "donation" | "governance" | "general";

const COPY: Record<Context, string> = {
  donation:
    "Donations are charitable gifts to the organization you choose — not investments. You receive no financial return, equity, profit, or claim of any kind in exchange.",
  governance:
    "C4C governance decides how charitable grant funds are allocated to vetted charities. Holding or voting with C4C is not an investment and confers no profit share, dividend, or claim on donations. The token's market price is independent of the charitable program.",
  general:
    "Crypto 4 a Cause is a charitable-giving and grant-governance platform. Donations are gifts, not investments. $C4C is a governance/utility token — any market trading of it is separate from the charitable program and is not a solicitation to invest. Nothing here is financial advice.",
};

/**
 * Reusable legal disclaimer that keeps the charitable side (donations, grants) clearly separated
 * from the speculative token side — the Howey/securities separation the platform depends on.
 */
const LegalDisclaimer = ({ context, className = "" }: { context: Context; className?: string }) => (
  <div
    className={`flex items-start gap-2.5 border-l-2 border-ed-line pl-4 text-[13px] leading-relaxed text-muted-foreground ${className}`}
  >
    
    <p>{COPY[context]}</p>
  </div>
);

export default LegalDisclaimer;
