import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ExternalLink } from "lucide-react";
import { getC4CTokenStats, C4C_ADDRESS, POLYGONSCAN, SHADOWZDEX_URL, type C4CTokenStats } from "@/lib/tokens";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-6)}`;

const TokenTracker = () => {
  const [stats, setStats] = useState<C4CTokenStats | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    getC4CTokenStats().then((s) => {
      if (active) {
        setStats(s);
        setLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Only real, on-chain facts — no fabricated holders / price / market cap.
  const supply = stats ? Math.round(stats.totalSupply).toLocaleString("en-US") : loaded ? "—" : "…";
  const metrics = [
    { label: "Total supply", value: supply, note: "from totalSupply()" },
    { label: "Network", value: "Polygon", note: "chain 137" },
    { label: "Decimals", value: stats ? String(stats.decimals) : "18", note: "ERC-20" },
  ];

  return (
    <section id="token" className="py-24 bg-muted/30">
      <div className="container mx-auto px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="text-center mb-16"
        >
          <span className="inline-block px-4 py-1.5 bg-primary/10 text-primary rounded-full text-sm font-medium mb-4">
            Token Tracker
          </span>
          <h2 className="font-editorial text-[44px] leading-[1.05] sm:text-4xl md:text-5xl text-foreground mb-4">
            $C4C on-chain
          </h2>
          <p className="text-muted-foreground max-w-2xl mx-auto">
            The $C4C token on Polygon. Supply is read live from the contract — no estimates.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="max-w-4xl mx-auto"
        >
          <div className="overflow-hidden rounded-3xl border border-border bg-card ">
            {/* Dark brand band */}
            <div className="flex flex-col gap-4 bg-surface-hero p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-none bg-mint/20">
                  <span className="font-editorial text-[30px] leading-tight text-mint">C4C</span>
                </div>
                <div>
                  <h3 className="font-editorial text-[30px] leading-tight text-inverse sm:text-2xl">$C4C</h3>
                  <p className="text-sm text-on-dark">Crypto 4 a Cause · Polygon</p>
                </div>
              </div>
              <span className="inline-flex w-fit items-center gap-2 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-900 animate-pulse" />
                Live on-chain
              </span>
            </div>

            {/* Real-fact grid */}
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {metrics.map((m) => (
                <div key={m.label} className="p-6 sm:p-7">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {m.label}
                  </div>
                  <div className="font-editorial text-[36px] leading-[1.05] text-foreground">{m.value}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{m.note}</div>
                </div>
              ))}
            </div>

            {/* Contract + actions */}
            <div className="flex flex-col gap-3 border-t border-border bg-muted/50 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <code className="font-mono text-sm text-muted-foreground">
                Contract {shortAddr(C4C_ADDRESS)}
              </code>
              <div className="flex flex-wrap gap-3">
                <a
                  href={`${POLYGONSCAN}/token/${C4C_ADDRESS}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-none border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  Polygonscan
                  <ExternalLink className="h-4 w-4" />
                </a>
                <a
                  href={SHADOWZDEX_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-none bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground "
                >
                  Trade on ShadowzDex
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};

export default TokenTracker;
