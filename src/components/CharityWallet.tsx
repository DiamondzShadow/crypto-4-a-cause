import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Wallet, Copy, Check, ExternalLink, ArrowLeftRight, Landmark } from "lucide-react";
import { api } from "@/lib/api";
import { thirdwebConfigured } from "@/lib/c4c";
import {
  getWalletBalances,
  DONATION_ASSETS,
  ARBISCAN,
  SHADOWZDEX_URL,
  type AssetBalance,
} from "@/lib/tokens";

const fmt = (n: number, decimals = 2) =>
  n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 0 : decimals });

interface Props {
  walletAddress: string;
  orgName: string;
}

const CharityWallet = ({ walletAddress, orgName }: Props) => {
  const [copied, setCopied] = useState(false);

  const balances = useQuery<AssetBalance[] | null>({
    queryKey: ["charity-balances", walletAddress],
    queryFn: () => getWalletBalances(walletAddress),
    enabled: thirdwebConfigured && !!walletAddress,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  // Total donations recorded to this wallet, grouped by asset.
  const received = useQuery({
    queryKey: ["charity-received", walletAddress],
    // Confirmed donations only, grouped by token (lowercase address).
    queryFn: () => api.received(walletAddress),
    staleTime: 60_000,
  });

  const copy = async () => {
    await navigator.clipboard.writeText(walletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="border-t border-ed-ink pt-5">
      <div className="flex items-center gap-2">
        <div className="hidden">
          <Wallet className="h-4 w-4 text-accent" />
        </div>
        <div>
          <p className="font-editorial text-[32px] leading-tight text-card-foreground">Receiving wallet</p>
          <p className="text-xs text-muted-foreground">{orgName}</p>
        </div>
      </div>

      {/* Address */}
      <div className="mt-4 flex items-center justify-between border-y border-ed-line bg-transparent px-4 py-3">
        <span className="min-w-0 break-all font-mono text-[13px] text-card-foreground">{walletAddress}</span>
        <div className="flex items-center gap-2">
          <button onClick={copy} className="text-muted-foreground transition-colors hover:text-accent" title="Copy address">
            {copied ? <Check className="h-4 w-4 text-accent" /> : <Copy className="h-4 w-4" />}
          </button>
          <a
            href={`${ARBISCAN}/address/${walletAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground transition-colors hover:text-accent"
            title="View on Arbiscan"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      {/* Balances + received, per asset */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {DONATION_ASSETS.map((a) => {
          const bal = balances.data?.find((b) => b.symbol === a.symbol)?.balance;
          const rec = received.data?.byToken[a.address.toLowerCase()];
          return (
            <div key={a.symbol} className="border-y border-ed-line bg-transparent px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{a.symbol}</p>
              <p className="mt-1 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">
                {thirdwebConfigured ? (bal == null ? "…" : fmt(bal)) : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                {rec ? `${fmt(rec)} received all-time` : "in wallet"}
              </p>
            </div>
          );
        })}
      </div>

      {/* Actions */}
      <div className="mt-4 flex flex-wrap gap-2">
        <a
          href={SHADOWZDEX_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-none bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
        >
          <ArrowLeftRight className="h-4 w-4" />
          Convert C4C → USDC
        </a>
        <span className="inline-flex items-center gap-1.5 rounded-none border border-dashed border-border px-4 py-2.5 text-sm text-muted-foreground">
          <Landmark className="h-4 w-4" />
          Bank off-ramp — coming soon
        </span>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Balances on Arbitrum. C4C gifts arrive here directly; USDC gifts arrive when you claim them below. A regulated
        fiat off-ramp is on the way.
      </p>
    </div>
  );
};

export default CharityWallet;
