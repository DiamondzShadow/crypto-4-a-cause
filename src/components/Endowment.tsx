import { motion } from "framer-motion";
import { Check, ArrowRight, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { useReserve } from "@/hooks/useReserve";
import { reserveExplorerUrl } from "@/lib/reserve";

const FEATURES = [
  {
    title: "Principal preserved",
    body: "Your donation is never spent down. It stays invested as permanent capital backing the fund.",
  },
  {
    title: "Yield-only grants",
    body: "Charities receive the reserve's earnings each epoch — a renewable stream, not a one-time payout.",
  },
  {
    title: "Verifiable on-chain",
    body: "Every deposit, position and grant is transparent and auditable. No black box.",
  },
];

const fmtUsd = (n?: number | null) => (n == null ? "—" : `$${Math.round(n).toLocaleString()}`);
const fmtPct = (n?: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);

const Endowment = () => {
  const reserve = useReserve();
  const r = reserve.data;
  const vaults = r?.vaults ?? [];

  return (
    <section id="endowment" className="relative overflow-hidden bg-surface-hero py-24">
      <div className="pointer-events-none absolute -top-32 left-[-8rem] h-[680px] w-[680px] rounded-full bg-mint/15 blur-[130px]" />

      <div className="container relative z-10 mx-auto grid items-center gap-14 px-6 lg:grid-cols-[1fr_460px]">
        {/* Left */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="flex flex-col gap-6"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.4em] text-mint">
            The endowment
          </span>
          <h2 className="font-editorial text-[44px] leading-[1.05] tracking-tight text-inverse sm:text-4xl">
            A Strategic Reserve that never runs dry
          </h2>
          <p className="max-w-2xl leading-relaxed text-on-dark">
            Donations are pooled into an on-chain endowment and deployed to institutional-grade
            lending vaults. The principal is preserved; only the yield is distributed. It's how a
            cause gets funded in perpetuity, not just once.
          </p>

          <div className="mt-2 flex flex-col gap-5">
            {FEATURES.map((f) => (
              <div key={f.title} className="flex gap-4">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-mint">
                  <Check className="h-4 w-4 text-primary-foreground" strokeWidth={3} />
                </div>
                <div>
                  <p className="font-editorial text-[24px] leading-tight text-inverse">{f.title}</p>
                  <p className="text-sm text-on-dark">{f.body}</p>
                </div>
              </div>
            ))}
          </div>

          {/* How to take part */}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Link
              to="/donate"
              className="group inline-flex items-center gap-2 rounded-none bg-primary px-5 py-3 text-[15px] font-semibold text-primary-foreground "
            >
              Donate to grow the reserve
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <a
              href={reserveExplorerUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-none border-[1.5px] border-white/[0.28] px-5 py-3 text-[15px] font-semibold text-inverse transition-colors hover:bg-white/10"
            >
              View the reserve on-chain
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </motion.div>

        {/* Right — live allocation panel */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="w-full rounded-none border border-white/10 bg-surface-deep p-7 "
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-on-dark">
              Reserve allocation
            </span>
            <span className="text-sm text-on-dark/70">
              {reserve.isLoading ? "Loading…" : reserve.isError ? "Unavailable" : "Live"}
            </span>
          </div>

          <p className="mt-5 font-display text-[40px] leading-none tracking-[-0.01em] text-inverse">
            {fmtUsd(r?.totalUsd)}
          </p>
          <p className="mt-3 text-sm text-on-dark">Total reserve · 100% principal-backed</p>

          <div className="my-5 h-px w-full bg-white/10" />

          {vaults.length > 0 ? (
            <div className="flex flex-col gap-5">
              {vaults.map((v) => (
                <div key={v.sink} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm text-inverse">
                      <span className="h-[9px] w-[9px] rounded-full bg-mint" />
                      {v.name}
                    </span>
                    <span className="text-sm font-semibold text-mint">
                      {v.apy == null ? "—" : `${fmtPct(v.apy)} APY`}
                    </span>
                  </div>
                  <div className="h-[7px] w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-mint transition-all"
                      style={{ width: `${Math.min(v.pct, 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm leading-relaxed text-on-dark/80">
              {reserve.isLoading
                ? "Reading live positions from the Strategic Reserve…"
                : "The reserve is being seeded — no active yield positions yet. Deposits deploy to Morpho vaults as the corpus grows."}
            </p>
          )}
        </motion.div>
      </div>
    </section>
  );
};

export default Endowment;
