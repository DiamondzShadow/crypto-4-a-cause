// How an approved charity receives Bitcoin donations: USDC or cbBTC on Base, to its verified wallet.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bitcoin, Loader2 } from "lucide-react";
import { api, type BtcPayout } from "@/lib/api";

// Bitcoin donations arrive on Base, so their totals are under the Base token addresses.
const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const BASE_CBBTC = "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf";

const OPTIONS: { key: BtcPayout; title: string; sub: string }[] = [
  { key: "usdc", title: "USDC", sub: "Dollars on Base. The amount holds its value." },
  { key: "cbbtc", title: "cbBTC", sub: "Bitcoin on Base, backed 1:1 by Coinbase. Its value moves with Bitcoin." },
  { key: "btc", title: "Bitcoin", sub: "Real BTC in your Bitcoin vault, claimed to your own wallet or account. Donors can give from Cash App and any exchange." },
];

type Props = { application: { id: string; organization_name: string; wallet_address: string; btc_payout?: BtcPayout; btc_vault?: { xpub: string } | null }; onChange?: (p: BtcPayout) => void };

const BtcPayoutCard = ({ application, onChange }: Props) => {
  const [payout, setPayout] = useState<BtcPayout>(application.btc_payout ?? "usdc");
  const [saving, setSaving] = useState<BtcPayout | null>(null);
  const [err, setErr] = useState("");
  const received = useQuery({
    queryKey: ["charity-received", application.wallet_address],
    queryFn: () => api.received(application.wallet_address),
    staleTime: 60_000,
  });
  const usdc = received.data?.byToken[BASE_USDC];
  const cbbtc = received.data?.byToken[BASE_CBBTC];

  const choose = async (p: BtcPayout) => {
    if (p === payout || saving) return;
    setErr("");
    setSaving(p);
    try {
      const next = (await api.setBtcPayout(application.id, p)).btc_payout;
      setPayout(next);
      onChange?.(next);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Couldn't save that. Please try again.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="border-t border-ed-ink pt-5">
      <div className="flex items-center gap-2">
        <div className="hidden">
          <Bitcoin className="h-4 w-4 text-accent" />
        </div>
        <div>
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">No. 05</p>
          <p className="m-0 mt-2 font-editorial text-[32px] leading-tight text-card-foreground">How Bitcoin gifts reach you</p>
          <p className="text-xs text-muted-foreground">{application.organization_name}</p>
        </div>
      </div>

      <fieldset className="mt-4 border-0 p-0">
        <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Receive Bitcoin gifts as</legend>
        <div role="radiogroup" className="border-t border-ed-line">
          {OPTIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              role="radio"
              aria-checked={payout === o.key}
              disabled={!!saving}
              onClick={() => void choose(o.key)}
              className="flex w-full items-baseline gap-4 border-b border-ed-line py-4 text-left"
            >
              <span className={`flex h-4 w-4 shrink-0 translate-y-0.5 items-center justify-center rounded-full border ${payout === o.key ? "border-ed-brand bg-ed-brand" : "border-ed-ink"}`} aria-hidden="true">{payout === o.key && <span className="h-1.5 w-1.5 rounded-full bg-ed-bg" />}</span>
              <span className="min-w-0">
              <span className={`flex items-center gap-2 font-editorial text-[26px] leading-tight ${payout === o.key ? "text-ed-ink" : "text-[#3A352F]"}`}>
                {o.title}
                {saving === o.key && <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />}
              </span>
              <span className="mt-1 block text-[14px] text-ed-muted">{o.sub}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      {err && <p className="mt-2 text-sm text-destructive" role="alert">{err}</p>}

      <div className="mt-6 grid grid-cols-2 gap-6">
        <div className="border-b border-ed-line pb-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Received as USDC</p>
          <p className="mt-1 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">${(usdc ?? 0).toFixed(2)}</p>
        </div>
        <div className="border-b border-ed-line pb-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Received as cbBTC</p>
          <p className="mt-1 font-editorial text-[36px] leading-[1.05] tracking-tight text-card-foreground">{(cbbtc ?? 0).toFixed(8).replace(/\.?0+$/, "")} BTC</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        With USDC or cbBTC, BOB Gateway converts each gift on Base and your verified wallet receives 97.5% of it on Base, the same address as on
        Arbitrum. With Bitcoin, gifts go to your Bitcoin vault (set it up on your <a href="/dashboard#vault">dashboard</a>) and you claim them, less the
        2.5% fee. Gifts already under way keep the choice they started with.
      </p>
    </div>
  );
};

export default BtcPayoutCard;
