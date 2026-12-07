import { motion } from "framer-motion";
import { Fingerprint, ScrollText, Coins, BadgeCheck, ExternalLink, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useCauseIP } from "@/hooks/useCauseIP";
import {
  storyAddressUrl,
  GENESIS_CAUSE_IP,
  CAUSE_IP_REGISTRY_NAME,
} from "@/lib/storyIp";

const FEATURES = [
  {
    icon: Fingerprint,
    title: "Registered as a Story IP Asset",
    body: "When a charity is approved, it's minted as an IP-NFT on Story — its brand, mission and impact become a verifiable, ownable on-chain asset.",
  },
  {
    icon: ScrollText,
    title: "Programmable licensing (PIL)",
    body: "A Programmable IP License sets the terms anyone can license the cause's content under, with a built-in commercial revenue share.",
  },
  {
    icon: Coins,
    title: "Royalties fund the endowment",
    body: "Licensing income flows to the cause's royalty vault and back into the Strategic Reserve — turning brand value into perpetual funding.",
  },
];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const g = GENESIS_CAUSE_IP;

const CauseIP = () => {
  const { data } = useCauseIP();

  return (
    <section id="cause-ip" className="bg-background py-24">
      <div className="container mx-auto grid items-center gap-14 px-6 lg:grid-cols-[1fr_460px]">
        {/* Left */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="flex flex-col gap-6"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.4em] text-accent">
            Cause-IP
          </span>
          <h2 className="font-editorial text-[44px] leading-[1.05] tracking-tight text-foreground sm:text-4xl">
            Every charity becomes programmable IP
          </h2>
          <p className="max-w-2xl leading-relaxed text-muted-foreground">
            A cause is more than a wallet. On C4C, each charity is registered on Story Protocol as
            an IP Asset with a programmable license — so its brand and content can be licensed, and
            every royalty routes back to fund the mission on-chain.
          </p>

          <div className="mt-2 flex flex-col gap-5">
            {FEATURES.map((f) => (
              <div key={f.title} className="flex gap-4">
                <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-none bg-transparent">
                  <f.icon className="h-5 w-5 text-accent" />
                </div>
                <div>
                  <p className="font-editorial text-[24px] leading-tight text-foreground">{f.title}</p>
                  <p className="text-sm text-muted-foreground">{f.body}</p>
                </div>
              </div>
            ))}
          </div>

          {/* How to take part */}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Link
              to="/apply"
              className="group inline-flex items-center gap-2 rounded-none bg-primary px-5 py-3 text-[15px] font-semibold text-primary-foreground "
            >
              Register your charity as IP
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <a
              href={storyAddressUrl(g.ipId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-none border border-border px-5 py-3 text-[15px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              Explore the IP on Story
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </motion.div>

        {/* Right — Genesis Cause-IP card (references always shown; live status when available) */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1 }}
          className="w-full rounded-none border border-border bg-card p-7 "
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {data?.registryName ?? CAUSE_IP_REGISTRY_NAME}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-transparent px-3 py-1">
              <span className="h-[7px] w-[7px] rounded-full bg-mint" />
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-badge-fg">
                Story L1
              </span>
            </span>
          </div>

          <p className="mt-5 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">
            Genesis Cause-IP
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            The C4C Fund itself · token #{g.tokenId}
            <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              soulbound
            </span>
          </p>

          <div className="my-5 h-px w-full bg-border" />

          <dl className="flex flex-col gap-3.5 text-sm">
            <Row label="IP Asset" value={short(g.ipId)} href={storyAddressUrl(g.ipId)} />
            <Row label="License (PIL)" value={`#${g.licenseTermsId} · ${g.revSharePct}% rev-share`} />
            <Row label="Royalty vault" value={short(g.royaltyVault)} href={storyAddressUrl(g.royaltyVault)} />
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="inline-flex items-center gap-1.5 font-medium text-accent">
                <BadgeCheck className="h-4 w-4" />
                {data?.genesis ? (data.genesis.linked ? "Linked on-chain" : "Pending") : "Live on Story"}
              </dd>
            </div>
          </dl>

          <div className="mt-5 border-t border-border pt-4">
            <a
              href={storyAddressUrl(g.ipId)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              Verify on Story explorer
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            {data && (
              <p className="mt-2 text-xs text-muted-foreground">
                {data.totalCauses} {data.totalCauses === 1 ? "cause" : "causes"} registered on-chain
              </p>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
};

const Row = ({ label, value, href }: { label: string; value: string; href?: string }) => (
  <div className="flex items-center justify-between">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="font-medium text-card-foreground">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 hover:text-accent"
        >
          <span className="font-mono">{value}</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      ) : (
        value
      )}
    </dd>
  </div>
);

export default CauseIP;
