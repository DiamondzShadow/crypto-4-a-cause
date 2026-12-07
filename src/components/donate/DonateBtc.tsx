// Bitcoin donations: the donor pays a Bitcoin address from any wallet, exchange or app. BOB Gateway converts the
// BTC to USDC or cbBTC on Base (the charity's choice) and delivers it to the charity's donation address; our server
// then splits it 97.5% / 2.5% on-chain (BtcDonationRouter) and records the gift.
// Own wallets pay Gateway directly (exact amount, 10 minutes). Exchanges and apps pay an address of ours with no
// deadline and any amount; once that payment confirms, the server passes it on to Gateway.
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Search } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api, type BtcConfig, type BtcOrder, type PublicCharity } from "@/lib/api";
import { btcOrderLink, saveBtcOrder } from "@/lib/btcOrders";
import { explorer } from "@/lib/contracts";

const PRESETS = [0.0005, 0.001, 0.005, 0.01];
const isBtcAddress = (a: string) => /^bc1[ac-hj-np-z02-9]{11,71}$/.test(a) || /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(a);
const btcText = (n: number) => n.toFixed(8).replace(/\.?0+$/, "");
const clock = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
/** What the charity receives, in words. */
const payoutName = (p: string | undefined) => (p === "cbbtc" ? "cbBTC (Bitcoin on Base)" : "USDC");
const SOURCES = [
  ["wallet", "My own wallet", "Trezor, Ledger, Sparrow, Xverse, BlueWallet and similar"],
  ["exchange", "An exchange or app", "Coinbase, Cash App, Kraken, Robinhood, Strike and similar"],
] as const;
type Source = (typeof SOURCES)[number][0];

/** The progress list: where the donation is now, as an index into the steps. */
function steps(order: BtcOrder): { labels: string[]; at: number } {
  const sym = order.payout_symbol ?? "USDC";
  if (order.mode === "relay") {
    const labels = [
      "Waiting for your Bitcoin payment",
      "Payment seen; waiting for one Bitcoin confirmation (often 10–30 minutes)",
      "Confirmed; passing it on to BOB Gateway",
      `Converting to ${sym}`,
      `${sym} arrived; paying the charity`,
      "Donated",
    ];
    const at = order.status === "donated" ? 5 : order.status === "delivered" ? 4
      : ({ waiting_payment: 0, confirming: 1, below_minimum: 1, forwarding: 2, converting: 3 } as const)[order.relay_stage ?? "waiting_payment"];
    return { labels, at };
  }
  const labels = ["Waiting for your Bitcoin payment", `Payment seen; converting to ${sym}`, `${sym} arrived; paying the charity`, "Donated"];
  return { labels, at: ["awaiting_payment", "in_progress", "delivered", "donated"].indexOf(order.status) };
}

function Steps({ order }: { order: BtcOrder }) {
  const { labels, at } = steps(order);
  const settled = order.status === "donated";
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {labels.map((label, i) => (
        <li key={label} className={`flex items-center gap-3 text-[15px] ${i <= at ? "text-ed-ink" : "text-ed-muted"}`}>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${i < at || settled ? "border-ed-brand bg-ed-brand text-white" : i === at ? "border-ed-accent" : "border-ed-line"}`}>
            {i < at || settled ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i === at ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ed-accent" aria-hidden="true" /> : null}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** "About $10.46 in USDC" or "About 0.00094976 cbBTC". */
function thanks(order: BtcOrder, charityName: string) {
  const out = (order.delivered_out ?? order.expected_out ?? 0) * 0.975;
  const what = order.payout === "cbbtc" ? `${btcText(out)} cbBTC (Bitcoin on Base)` : `$${out.toFixed(2)} in USDC`;
  return `Thank you. About ${what} reached ${charityName}, and 2.5% supported the platform.`;
}

/** A gift to a charity that takes Bitcoin: its own vault address, any wallet or app, any amount, no deadline. */
function VaultOrder({ order, charity }: { order: BtcOrder; charity: PublicCharity }) {
  const uri = `bitcoin:${order.deposit_address}?amount=${btcText(order.btc)}`;
  const seen = order.btc_received_sats != null && order.btc_received_sats > 0;
  const labels = ["Waiting for your Bitcoin payment", "Payment seen; waiting for one Bitcoin confirmation (often 10–30 minutes)", `Donated to ${charity.organization_name}'s Bitcoin vault`];
  const at = order.status === "donated" ? 2 : seen ? 1 : 0;
  return (
    <div className="flex flex-col gap-5">
      {order.status === "awaiting_payment" && !seen && (
        <>
          <p className="m-0 text-[17px] leading-relaxed">
            Send about <b>{btcText(order.btc)} BTC</b> to this address from any Bitcoin wallet, exchange or app, including Cash App and Coinbase. Any
            amount works, there's no time limit, and it's fine if the app takes its fee out of the amount.
          </p>
          <div className="flex flex-col items-start gap-5 sm:flex-row">
            <div className="shrink-0 border border-ed-line bg-white p-3">
              <QRCodeSVG value={uri} size={168} marginSize={0} title="Bitcoin address and amount" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <CopyField label="Bitcoin address" value={order.deposit_address} />
              <CopyField label="Amount (BTC)" value={btcText(order.btc)} />
            </div>
          </div>
          <div className="flex flex-col gap-2 border-l-2 border-ed-line pl-4 text-[14px] leading-[1.6] text-ed-muted">
            <p className="m-0"><b className="text-ed-ink">Choose the Bitcoin network</b> if the app asks, not Lightning or another network. Use this address for this donation only.</p>
            <p className="m-0">
              This address belongs to {charity.organization_name}'s Bitcoin vault. Your gift stays in Bitcoin: no conversion. Crypto 4 A Cause can't
              move it alone; the charity claims it, and 2.5% supports the platform at that moment.
            </p>
          </div>
        </>
      )}
      {seen && <p className="m-0 border-l-2 border-ed-brand pl-4 text-[15px]">Received <b>{btcText(order.btc_received_sats! / 1e8)} BTC</b></p>}
      {order.status !== "failed" && (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {labels.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 text-[15px] ${i <= at ? "text-ed-ink" : "text-ed-muted"}`}>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${i < at || order.status === "donated" ? "border-ed-brand bg-ed-brand text-white" : i === at ? "border-ed-accent" : "border-ed-line"}`}>
                {i < at || order.status === "donated" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i === at ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ed-accent" aria-hidden="true" /> : null}
              </span>
              {label}
            </li>
          ))}
        </ol>
      )}
      {order.status === "donated" && (
        <p className="m-0 border-l-2 border-ed-brand pl-4 text-[15px]">
          Thank you. {btcText((order.btc_received_sats ?? 0) / 1e8)} BTC reached {charity.organization_name}'s Bitcoin vault, as Bitcoin.
        </p>
      )}
      {order.status === "failed" && <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">This donation didn't go through. Start a new donation to give.</p>}
      {order.btc_txid && (
        <a href={explorer.btcTx(order.btc_txid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm">
          Your Bitcoin payment <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
      {order.status !== "donated" && order.status !== "failed" && <CopyField label="Link to this donation: bookmark it to come back any time" value={btcOrderLink(order.id)} />}
      <p className="m-0 text-xs text-ed-muted">Donation reference {order.id}. This page updates by itself while it is open, and this browser remembers it.</p>
    </div>
  );
}

/** An exchange or app donation: an address of ours with no deadline that takes any amount. */
function RelayOrder({ order, charity, cfg }: { order: BtcOrder; charity: PublicCharity; cfg: BtcConfig }) {
  const minBtc = btcText(cfg.relay_min_sats / 1e8);
  const uri = `bitcoin:${order.deposit_address}?amount=${btcText(order.btc)}`;
  const open = !["donated", "refunded", "failed"].includes(order.status);
  return (
    <div className="flex flex-col gap-5">
      {order.relay_stage === "waiting_payment" && order.status === "awaiting_payment" && (
        <>
          <p className="m-0 text-[17px] leading-relaxed">
            From your exchange or app's <b>Send</b> or <b>Withdraw</b> screen, send about <b>{btcText(order.btc)} BTC</b> to this address. Any amount of at
            least {minBtc} BTC works. There's no time limit, and it's fine if the exchange takes its fee out of the amount.
          </p>
          <div className="flex flex-col items-start gap-5 sm:flex-row">
            <div className="shrink-0 border border-ed-line bg-white p-3">
              <QRCodeSVG value={uri} size={168} marginSize={0} title="Bitcoin address and amount" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              <CopyField label="Bitcoin address" value={order.deposit_address} />
              <CopyField label="Amount (BTC)" value={btcText(order.btc)} />
            </div>
          </div>
          <div className="flex flex-col gap-2 border-l-2 border-ed-line pl-4 text-[14px] leading-[1.6] text-ed-muted">
            <p className="m-0">
              <b className="text-ed-ink">Choose the Bitcoin network</b> if the exchange asks, not Lightning or another network. Use this address for this
              donation only.
            </p>
            <p className="m-0">
              This address belongs to Crypto 4 A Cause. Once your payment has one Bitcoin confirmation, we pass it on to BOB Gateway, which converts it to{" "}
              {payoutName(order.payout)} for {charity.organization_name}. The network fee for that step, usually a few hundred sats, comes out of the
              donation.
            </p>
          </div>
        </>
      )}
      {order.relay_stage === "below_minimum" && order.btc_received_sats != null && (
        <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] leading-relaxed text-[#8A5A14]">
          {btcText(order.btc_received_sats / 1e8)} BTC arrived, less than the {btcText(cfg.min_sats / 1e8)} BTC BOB Gateway can convert once the network
          fee to pass it on is taken out. You can send more to the same address within two hours of your first payment, and it will all go together.
          Otherwise it is sent back to {order.refund_address}, less the network fee.
        </p>
      )}
      {order.btc_received_sats != null && order.status !== "failed" && (
        <p className="m-0 border-l-2 border-ed-brand pl-4 text-[15px]">
          Received <b>{btcText(order.btc_received_sats / 1e8)} BTC</b>
          {order.forward_sats != null && <> · {btcText(order.forward_sats / 1e8)} BTC passed on to BOB Gateway after a {order.relay_fee_sats?.toLocaleString("en-US")}-sat network fee</>}
        </p>
      )}
      {open && <Steps order={order} />}
      {order.status === "donated" && <p className="m-0 border-l-2 border-ed-brand pl-4 text-[15px]">{thanks(order, charity.organization_name)}</p>}
      {order.status === "refunded" && (
        <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">
          {order.relay_refund_txid
            ? `${order.relay_note === "above_maximum"
                ? `What arrived was more than the ${btcText(cfg.max_sats / 1e8)} BTC one donation can convert`
                : order.relay_note === "gateway_unavailable"
                  ? "BOB Gateway couldn't take the conversion for a full day"
                  : `What arrived was below the ${btcText(cfg.min_sats / 1e8)} BTC that BOB Gateway converts after network fees`}, so ${btcText((order.relay_refund_sats ?? 0) / 1e8)} BTC was sent back to ${order.refund_address}.`
            : `The conversion couldn't complete, so BOB Gateway refunded your Bitcoin to ${order.refund_address}, less the network fee.`}
        </p>
      )}
      {order.status === "failed" && (
        <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">
          {order.relay_note === "too_small_to_return"
            ? "What arrived at this address was too small to convert or to send back after Bitcoin network fees."
            : "This donation didn't go through. Start a new donation to give."}
        </p>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        {order.btc_txid && (
          <a href={explorer.btcTx(order.btc_txid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
            Your Bitcoin payment <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
        {order.relay_refund_txid && (
          <a href={explorer.btcTx(order.relay_refund_txid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
            The return payment <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
        {order.flush_tx && (
          <a href={explorer.baseTx(order.flush_tx)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
            Payout to the charity <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
      {open && <CopyField label="Link to this donation: bookmark it to come back any time" value={btcOrderLink(order.id)} />}
      <p className="m-0 text-xs text-ed-muted">
        Donation reference {order.id}. This page updates by itself while it is open. Closing it doesn't stop the donation: this browser remembers it,
        and you can find it again from the Donate page with your refund address.
      </p>
    </div>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2 border-y border-ed-ink py-3">
        <span className="min-w-0 flex-1 break-all font-mono text-sm">{value}</span>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
          className="inline-flex shrink-0 items-center gap-1 text-[14px] font-medium text-ed-brand underline underline-offset-4"
        >
          {done ? <Check className="h-4 w-4 text-ed-accent" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {done ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

const fmtDate = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const STATUS_TEXT: Record<BtcOrder["status"], string> = {
  awaiting_payment: "Waiting for payment", in_progress: "Payment seen, converting", delivered: "Paying the charity",
  donated: "Donated", refunded: "Refunded", failed: "Closed",
};

function SourcePicker({ source, onPick }: { source: Source | null; onPick: (s: Source) => void }) {
  return (
    <fieldset className="m-0 flex flex-col border-0 p-0">
      <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Where are you sending the Bitcoin from?</legend>
      <div role="radiogroup" className="border-t border-ed-line">
        {SOURCES.map(([key, title, sub]) => {
          const on = source === key;
          return (
            <button key={key} type="button" role="radio" aria-checked={on} onClick={() => onPick(key)} className="flex w-full items-baseline gap-4 border-b border-ed-line py-4 text-left">
              <span className={`flex h-4 w-4 shrink-0 translate-y-0.5 items-center justify-center rounded-full border ${on ? "border-ed-brand bg-ed-brand" : "border-ed-ink"}`} aria-hidden="true">
                {on && <span className="h-1.5 w-1.5 rounded-full bg-ed-bg" />}
              </span>
              <span>
                <span className={`block font-editorial text-[24px] leading-tight ${on ? "text-ed-ink" : "text-[#3A352F]"}`}>{title}</span>
                <span className="mt-1 block text-[14px] text-ed-muted">{sub}</span>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * What a donor needs before giving Bitcoin to this charity, in four plain lines (owner, 2026-12-07: clear at a glance).
 * The two ways and the technical detail sit behind "How Bitcoin giving works". The charity chooses the way, not the donor.
 */
function BtcWays({ kept, name, cfg, payout }: { kept: boolean; name: string; cfg: BtcConfig; payout?: string }) {
  const facts: [string, string][] = kept
    ? [
        ["Send from", "Any wallet, exchange or app, including Cash App and Coinbase"],
        ["Minimum", `${btcText((cfg.vault_min_sats ?? 10_000) / 1e8)} BTC`],
        ["Time limit", "None"],
        ["Fee", "2.5% to run the platform. Nothing to convert, so no other fee."],
      ]
    : [
        ["Send from", "Your own wallet. Exchanges are often too slow."],
        ["Minimum", `${btcText(cfg.min_sats / 1e8)} BTC`],
        ["Time limit", "10 minutes, for the exact amount"],
        ["Fees", "The converter’s fee first (about 4.5% on an $11 gift), then 2.5%"],
      ];
  return (
    <section aria-label="Giving Bitcoin to this charity">
      <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Giving Bitcoin to {name}</p>
      <h3 className="m-0 mt-2 font-editorial text-[30px] leading-tight">{kept ? "Your gift stays Bitcoin." : payout === "cbbtc" ? "Your gift is converted to Bitcoin on Base on arrival." : "Your gift is converted to dollars on arrival."}</h3>
      <dl className="m-0 mt-4 border-t border-ed-ink">
        {facts.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-4 border-b border-ed-line py-3">
            <dt className="text-[14px] text-ed-muted">{k}</dt>
            <dd className="m-0 font-editorial text-[20px] leading-snug">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 mt-3 text-[13px] text-ed-muted">Send on the Bitcoin network, not Lightning. Bitcoin payments are final.</p>
      <details className="mt-3 group">
        <summary className="cursor-pointer list-none text-[15px] text-ed-ink underline decoration-ed-line underline-offset-4 hover:decoration-ed-ink">
          How Bitcoin giving works <span aria-hidden="true">→</span>
        </summary>
        <div className="mt-4 space-y-4 border-l-2 border-ed-line pl-4 text-[14px] leading-[1.6] text-[#3A352F]">
          <p className="m-0">Each charity chooses one of two ways to take Bitcoin.</p>
          <p className="m-0">
            <span className="font-editorial text-[18px] text-ed-ink">Kept as Bitcoin.</span> Your gift goes to the charity’s own Bitcoin vault and stays
            Bitcoin. Moving it takes two keys, the charity’s and ours, and ours signs only when the 2.5% fee is paid, so neither side can take it alone.
            Send any time, from anywhere, including Cash App and Coinbase. The charity pays the Bitcoin network fee when it collects, which is why there’s a
            small minimum.
          </p>
          <p className="m-0">
            <span className="font-editorial text-[18px] text-ed-ink">Converted on arrival.</span> BOB Gateway, a conversion service, turns your Bitcoin
            into USDC, a dollar stablecoin, or cbBTC, Bitcoin on Base, and the charity receives 97.5%. Each payment address lasts 10 minutes and expects the
            exact amount, which exchanges often can’t manage. If the conversion can’t complete, your Bitcoin goes back to the refund address you give.
          </p>
          <p className="m-0">Either way, Crypto 4 A Cause never holds your gift, and the charity sends your donation acknowledgment.</p>
        </div>
      </details>
    </section>
  );
}

/** Find a Bitcoin donation again by the refund address the donor gave. */
function FindDonation({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [rows, setRows] = useState<BtcOrder[] | null>(null);
  const find = async () => {
    setErr("");
    setBusy(true);
    try {
      setRows(await api.findBtcOrders(q.trim()));
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Couldn't look that up. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="border-t border-ed-line pt-4">
      <summary className="cursor-pointer text-[15px] text-ed-ink underline decoration-ed-line underline-offset-4">Already started a Bitcoin donation? Find it</summary>
      <div className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          The Bitcoin refund address you gave for the donation
          <div className="flex gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) find(); }}
              placeholder="bc1…"
              autoComplete="off"
              spellCheck={false}
              className="h-11 min-w-0 flex-1 border-0 border-b border-ed-ink bg-transparent font-mono text-[13px] outline-none focus:border-ed-brand"
            />
            <button type="button" onClick={find} disabled={busy || !q.trim()} className="inline-flex items-center gap-1.5 text-[15px] font-medium text-ed-brand underline underline-offset-4 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
              Find
            </button>
          </div>
        </label>
        {err && <p className="m-0 text-sm text-ed-warn">{err}</p>}
        {rows && rows.length === 0 && <p className="m-0 text-sm text-ed-muted">No Bitcoin donations match that.</p>}
        {rows && rows.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)} className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-ed-line py-3 text-left text-[14px] hover:text-ed-brand">
                  <span><b>{btcText(r.btc)} BTC</b> to {r.charity_name ?? "a charity"}</span>
                  <span className="text-ed-muted">{STATUS_TEXT[r.status]} · {fmtDate(r.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

export default function DonateBtc({ charity, resumeId, onOpen }: { charity: PublicCharity; resumeId?: string; onOpen: (id: string) => void }) {
  const [cfg, setCfg] = useState<BtcConfig | null>(null);
  // Where the donor pays from. Own wallets pay Gateway the exact amount; exchanges and apps (which take their fee
  // out and can hold a send) get an address of ours with no deadline, when the server offers one.
  const [source, setSource] = useState<Source | null>(null);
  const [btc, setBtc] = useState("0.001");
  const [refund, setRefund] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [order, setOrder] = useState<BtcOrder | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    api.btcConfig().then(setCfg, () => setCfg({ enabled: false, min_sats: 25000, max_sats: 100_000_000, fee_bps: 250, exchange_buffer_sats: 1_000, relay: false, relay_min_sats: 30_000 }));
  }, []);
  // Reopened from a link, the saved list or a lookup.
  useEffect(() => {
    if (resumeId) api.btcOrder(resumeId).then(setOrder).catch(() => setErr("Couldn't load that donation. Check the link and try again."));
  }, [resumeId]);
  // Follow the order until it settles.
  useEffect(() => {
    if (!order || ["donated", "refunded", "failed"].includes(order.status)) return;
    const t = setInterval(() => api.btcOrder(order.id).then(setOrder).catch(() => {}), 15_000);
    return () => clearInterval(t);
  }, [order]);
  // The payment window counts down by the second while the order waits for payment.
  const waiting = order?.status === "awaiting_payment";
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  const sats = Math.round(Number(btc) * 1e8);
  const relay = source === "exchange" && !!cfg?.relay;
  const min = relay ? cfg!.relay_min_sats : cfg?.min_sats ?? 25000;
  const max = cfg?.max_sats ?? 100_000_000;
  const amountOk = Number.isFinite(sats) && sats >= min && sats <= max;
  const refundOk = isBtcAddress(refund.trim());

  const start = async (again?: BtcOrder) => {
    setErr("");
    setBusy(true);
    try {
      const o = await api.createBtcOrder({
        charity_application_id: charity.id, sats: again?.sats ?? sats, refund_address: again?.refund_address ?? (refund.trim() || undefined),
        source: again ? "wallet" : source ?? "wallet",
      });
      saveBtcOrder({ id: o.id, charity_id: charity.id, charity_name: charity.organization_name, btc: o.btc, created_at: o.created_at });
      onOpen(o.id); // puts the donation's own link in the address bar
      setOrder(o);
      setNow(Date.now());
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Couldn't start the donation. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!cfg) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-ed-accent" aria-label="Loading" /></div>;
  if (!cfg.enabled) {
    return <p className="m-0 border-l-2 border-ed-line pl-4 text-ed-muted">Bitcoin donations are being switched on. Please check back soon.</p>;
  }

  // ---------------------------------------------------------------- pay and follow
  if (order?.mode === "vault") return <VaultOrder order={order} charity={charity} />;
  if (order?.mode === "relay") return <RelayOrder order={order} charity={charity} cfg={cfg} />;
  if (order) {
    const settled = order.status === "donated";
    const buffer = cfg?.exchange_buffer_sats ?? 1_000;
    const sendSats = source === "exchange" ? order.sats + buffer : order.sats;
    const sendBtc = btcText(sendSats / 1e8);
    const uri = `bitcoin:${order.deposit_address}?amount=${sendBtc}`;
    const left = new Date(order.pay_by ?? order.created_at).getTime() - now;
    // Past the window with nothing received: the address no longer takes payment, so stop showing it.
    const expired = order.status === "awaiting_payment" && order.btc_received_sats == null && left <= 0;
    const short = order.btc_received_sats != null && order.btc_received_sats < order.sats;
    // Gateway converts within minutes of the payment confirming, and refunds a short payment on its own within
    // about an hour (seen 12-04). Only past 2 hours unresolved does the donor need to contact support.
    const stuck = order.status === "in_progress" && !!order.btc_seen_at && Date.now() - new Date(order.btc_seen_at).getTime() > 2 * 3_600_000;
    const supportMail = `mailto:gateway@gobob.xyz?subject=${encodeURIComponent(`Bitcoin payment not converted: order ${order.gateway_order_id ?? order.id}`)}&body=${encodeURIComponent(
      `Hello BOB Gateway team,\n\nMy Bitcoin payment for a donation on crypto4ac.com has confirmed but hasn't been converted.\n\n` +
      `Order ID: ${order.gateway_order_id ?? "(see reference)"}\nDonation reference: ${order.id}\nDeposit address: ${order.deposit_address}\n` +
      `Bitcoin transaction: ${order.btc_txid ?? ""}\nAmount asked: ${order.sats} sats\nAmount received: ${order.btc_received_sats ?? ""} sats\n` +
      `Refund address: ${order.refund_address}\n\nPlease complete the conversion or refund the Bitcoin to the refund address.\n`)}`;
    return (
      <div className="flex flex-col gap-5">
        {expired && (
          <div className="flex flex-col gap-3 border-l-2 border-[#8A5A14] pl-4 text-[15px] leading-relaxed text-[#8A5A14]">
            <b>This address has closed. Don't send Bitcoin to it.</b>
            <span>
              Each Bitcoin donation address takes payment for 10 minutes. Nothing arrived in time, so get a new address for the same
              donation of {btcText(order.btc)} BTC and send right away. If you already sent to the old address, BOB Gateway refunds it
              to {order.refund_address}, less a small network fee.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void start(order)}
              className="inline-flex items-center gap-2 self-start bg-ed-brand px-5 py-3 font-medium text-white hover:bg-[#24402F] disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Get a new address
            </button>
            {err && <span role="alert">{err}</span>}
          </div>
        )}
        {order.status === "awaiting_payment" && !expired && (
          <>
            <p
              role="timer"
              aria-live="off"
              className={`m-0 flex items-baseline gap-2 border-y py-3 text-[17px] ${left < 3 * 60_000 ? "border-[#8A5A14] text-[#8A5A14]" : "border-ed-line"}`}
            >
              <span>Time left to send:</span>
              <b className="font-mono text-2xl tabular-nums">{clock(left)}</b>
            </p>
            {!source && <SourcePicker source={source} onPick={setSource} />}
            {source && (
              <>
                <p className="m-0 text-[17px] leading-relaxed">
                  Send <b>{sendBtc} BTC</b> to this address{source === "exchange" ? ", from the exchange's Send or Withdraw screen," : ""} before the
                  timer runs out. Bitcoin that arrives after that is refunded instead of donated.
                </p>
                <div className="flex flex-col items-start gap-5 sm:flex-row">
                  <div className="shrink-0 border border-ed-line bg-white p-3">
                    <QRCodeSVG value={uri} size={168} marginSize={0} title="Bitcoin address and amount" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-4">
                    <CopyField label="Bitcoin address" value={order.deposit_address} />
                    <CopyField label="Amount to send (BTC)" value={sendBtc} />
                  </div>
                </div>
                <div className="flex flex-col gap-2 border-l-2 border-ed-line pl-4 text-[14px] leading-[1.6] text-ed-muted">
                  {source === "exchange" ? (
                    <>
                    <p className="m-0 text-ed-warn">
                      <b>Exchanges can be too slow for this.</b> Coinbase and other exchanges often hold a send to a new address for 15 minutes or
                      more for their own security checks. Bitcoin that arrives after the timer runs out is refunded, less fees. For the surest
                      donation, withdraw the Bitcoin to your own wallet first, then donate from that wallet.
                    </p>
                    <p className="m-0">
                      Exchanges take their fee out of what you send, and a payment that arrives short is refunded instead of donated. So this amount
                      is {btcText(order.btc)} BTC for the donation plus {buffer.toLocaleString("en-US")} sats (about {btcText(buffer / 1e8)} BTC) to cover
                      the exchange's fee, worked out from current Bitcoin fees. Whatever the fee doesn't use isn't returned. Type or scan the amount exactly as
                      shown.
                    </p>
                    </>
                  ) : (
                    <>
                      <p className="m-0">
                        Your wallet adds the network fee on top, so send exactly this amount. Scan the code with your phone wallet, or copy the address and
                        amount into Send.
                      </p>
                      <p className="m-0">
                        <b className="text-ed-ink">A Bitcoin app on this device, like Trezor Suite:</b>{" "}
                        <a href={uri}>open it with the address and amount filled in</a>.
                      </p>
                    </>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {short && !stuck && order.status !== "refunded" && order.status !== "failed" && (
          <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">
            {short
              ? `This address received ${btcText(order.btc_received_sats! / 1e8)} BTC, less than the ${btcText(order.btc)} BTC asked for, so it won't be converted. BOB Gateway refunds it to ${order.refund_address} automatically, usually within about an hour of the payment confirming, less a small network fee. You can then start a new donation for the exact amount.`
              : `This address received ${btcText(order.btc_received_sats! / 1e8)} BTC, not the ${btcText(order.btc)} BTC asked for. BOB Gateway may refund it to ${order.refund_address} instead of converting it.`}
          </p>
        )}
        {stuck && (
          <div className="flex flex-col gap-3 border-l-2 border-[#8A5A14] pl-4 text-[15px] leading-relaxed text-[#8A5A14]">
            <b>{short ? "Your refund is taking longer than usual." : "Your Bitcoin arrived, but BOB Gateway hasn't converted it yet."}</b>
            <span>
              {short
                ? `Your payment arrived ${(order.sats - order.btc_received_sats!).toLocaleString("en-US")} sats short, and BOB Gateway usually refunds that within about an hour. `
                : "Conversion usually takes a few minutes after the payment confirms. "}
              More than two hours have passed. Only BOB Gateway can convert or refund your Bitcoin to {order.refund_address}: email their support with the
              details below, which are filled in for you.
            </span>
            <a href={supportMail} className="self-start rounded-none bg-ed-brand px-4 py-2.5 font-semibold text-white no-underline hover:bg-[#0E4A3A]">
              Email BOB Gateway support
            </a>
            {order.gateway_order_id && <CopyField label="Gateway order ID" value={order.gateway_order_id} />}
          </div>
        )}
        {order.status !== "refunded" && order.status !== "failed" && !expired && <Steps order={order} />}
        {settled && <p className="m-0 border-l-2 border-ed-brand pl-4 text-[15px]">{thanks(order, charity.organization_name)}</p>}
        {order.status === "refunded" && (
          <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">
            {order.btc_received_sats != null && order.btc_received_sats < order.sats
              ? `The payment arrived short of the ${btcText(order.btc)} BTC asked for, so BOB Gateway refunded it to ${order.refund_address}, less a small network fee. Start a new donation and send so the address receives the exact amount.`
              : order.btc_seen_at && order.pay_by && new Date(order.btc_seen_at).getTime() > new Date(order.pay_by).getTime()
                ? `The payment arrived after this address's 10-minute window had closed, so BOB Gateway refunded it to ${order.refund_address}, less a small network fee. Start a new donation and send as soon as the address appears, from your own wallet if your exchange holds sends.`
                : `The conversion couldn't complete, so your Bitcoin was refunded to ${order.refund_address}, less the Bitcoin network fee.`}
          </p>
        )}
        {order.status === "failed" && (
          <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[15px] text-[#8A5A14]">
            This donation didn't go through. If you sent Bitcoin, it is refunded to {order.refund_address}. Start a new donation to try again.
          </p>
        )}
        <div className="flex flex-wrap gap-4 text-sm">
          {order.btc_txid && (
            <a href={explorer.btcTx(order.btc_txid)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
              Your Bitcoin payment <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {order.flush_tx && (
            <a href={explorer.baseTx(order.flush_tx)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
              Payout to the charity <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
        {!settled && order.status !== "refunded" && order.status !== "failed" && (
          <CopyField label="Link to this donation: bookmark it to come back any time" value={btcOrderLink(order.id)} />
        )}
        <p className="m-0 text-xs text-ed-muted">
          Donation reference {order.id}. This page updates by itself while it is open. Closing it doesn't stop the donation: this browser
          remembers it, and you can find it again from the Donate page with your refund address.
        </p>
      </div>
    );
  }

  // ---------------------------------------------------------------- a charity that takes Bitcoin: amount only
  if (charity.btc_payout === "btc" && charity.btc_vault && cfg.vault) {
    const vaultMin = cfg.vault_min_sats ?? 10_000;
    const okAmt = Number.isFinite(sats) && sats >= vaultMin && sats <= max;
    return (
      <div className="flex flex-col gap-8">
        <BtcWays kept name={charity.organization_name} cfg={cfg} />
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">About how much will you send?</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {PRESETS.map((p) => (
              <button key={p} type="button" aria-pressed={btc === String(p)} onClick={() => setBtc(String(p))}
                className={`font-editorial text-[26px] leading-tight ${btc === String(p) ? "text-ed-ink underline decoration-ed-brand decoration-2 underline-offset-[9px]" : "text-ed-muted hover:text-ed-ink"}`}>
                {p} BTC
              </button>
            ))}
          </div>
          <input type="number" inputMode="decimal" min="0" step="any" value={btc} onChange={(e) => setBtc(e.target.value)} aria-label="Amount in BTC"
            className="h-12 border-0 border-b border-ed-ink bg-transparent font-editorial text-[24px] outline-none focus:border-ed-brand" />
        </fieldset>
        {err && <p className="m-0 border-l-2 border-destructive pl-4 text-[14px] text-destructive">{err}</p>}
        <button type="button" onClick={() => void start()} disabled={busy || !okAmt}
          className="flex items-center justify-between gap-2 bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60">
          <span className="inline-flex items-center gap-2">{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Get the Bitcoin address</span>
          <span className="font-editorial text-[26px] italic" aria-hidden="true">→</span>
        </button>
      </div>
    );
  }

  // ---------------------------------------------------------------- amount and refund address
  return (
    <div className="flex flex-col gap-8">
      <BtcWays kept={false} name={charity.organization_name} cfg={cfg!} payout={charity.btc_payout} />
      <SourcePicker source={source} onPick={setSource} />
      {source === "exchange" && !relay && (
        <p className="m-0 border-l-2 border-[#8A5A14] pl-4 text-[14px] leading-[1.6] text-[#3A352F]">
          Exchanges often take longer than 10 minutes to send, and a late payment comes back to you less a network fee. Giving from Coinbase or Cash
          App? Choose a charity whose gifts stay Bitcoin: no time limit. <a href="/donate" className="text-ed-brand underline underline-offset-4">See the charities</a>
        </p>
      )}
      <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
        <legend className="mb-3 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{relay ? "About how much will you send?" : "Amount"}</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={btc === String(p)}
              onClick={() => setBtc(String(p))}
              className={`font-editorial text-[26px] leading-tight ${btc === String(p) ? "text-ed-ink underline decoration-ed-brand decoration-2 underline-offset-[9px]" : "text-ed-muted hover:text-ed-ink"}`}
            >
              {p} BTC
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-[14px] text-ed-muted">
          Or enter an amount in BTC
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={btc}
            onChange={(e) => setBtc(e.target.value)}
            className="h-12 border-0 border-b border-ed-ink bg-transparent font-editorial text-[24px] outline-none focus:border-ed-brand"
          />
        </label>
        {!amountOk && btc !== "" && <span className="text-sm text-ed-warn">Between {min / 1e8} and {max / 1e8} BTC.</span>}
        {relay && amountOk && (
          <span className="text-sm text-ed-muted">
            Any amount of at least {btcText(min / 1e8)} BTC can arrive. The exchange's fee can come out of it, and there's no time limit.
          </span>
        )}
      </fieldset>
      <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">
        Your Bitcoin address, for a refund if the conversion can’t complete
        <input
          value={refund}
          onChange={(e) => setRefund(e.target.value)}
          placeholder="bc1…"
          autoComplete="off"
          spellCheck={false}
          className="h-12 border-0 border-b border-ed-ink bg-transparent font-mono text-[14px] outline-none focus:border-ed-brand"
        />
        {refund && !refundOk && <span className="text-sm font-normal text-ed-warn">That doesn't look like a Bitcoin address.</span>}
      </label>
      <div className="border-l-2 border-ed-brand pl-4 text-[14px] leading-[1.6] text-ed-muted">
        {relay && <>Your Bitcoin goes to a donation address of Crypto 4 A Cause first. Once it has one confirmation, we pass it on to BOB Gateway. </>}
        BOB Gateway converts your Bitcoin to {payoutName(charity.btc_payout)} on Base, minus its own fees, and delivers it to {charity.organization_name}'s
        donation address. In one transaction 97.5% goes to the charity's verified wallet and 2.5% supports the platform. Bitcoin payments are final once converted.
      </div>
      {err && <p className="m-0 border-l-2 border-destructive pl-4 text-[14px] text-destructive">{err}</p>}
      <button
        type="button"
        onClick={() => void start()}
        disabled={busy || !source || !amountOk || !refundOk}
        className="flex items-center justify-between gap-2 bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="inline-flex items-center gap-2">{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Get the Bitcoin address</span>
        <span className="font-editorial text-[26px] italic" aria-hidden="true">→</span>
      </button>
      <FindDonation onOpen={onOpen} />
    </div>
  );
}
