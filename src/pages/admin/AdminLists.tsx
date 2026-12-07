// The review desk's other sections: listed charities, gifts, Bitcoin gifts and payout-wallet changes, each a ruled list.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { ARBISCAN } from "@/lib/tokens";
import { PageHead, wrap } from "@/components/site/editorial";
import { AdminShell, CATEGORY, caps, day, money, useAdminApps } from "./shell";

const useIsAdmin = () => !!useAuth().user?.roles.includes("admin");
const Empty = ({ text }: { text: string }) => <p className="m-0 border-t border-ed-ink pt-6 font-editorial text-[24px] italic text-ed-muted">{text}</p>;
const Loading = () => <p className="m-0 border-t border-ed-ink pt-6 font-editorial text-[22px] italic text-ed-muted">Loading…</p>;

const Charities = () => {
  const { apps } = useAdminApps(useIsAdmin());
  const listed = (apps.data ?? []).filter((a) => a.status === "approved");
  const other = (apps.data ?? []).filter((a) => a.status === "rejected");
  return (
    <>
      <PageHead folio="Review desk · Charities" title="Charities listed." lede={`${listed.length} listed on the site${other.length ? `, ${other.length} not approved` : ""}.`} />
      <section className={`${wrap} pb-24`}>
        {apps.isLoading ? <Loading /> : listed.length === 0 ? <Empty text="None listed yet." /> : (
          <ol className="m-0 list-none border-t border-ed-ink p-0">
            {listed.map((a, i) => (
              <li key={a.id} className="grid gap-x-8 gap-y-2 border-b border-ed-line py-6 md:grid-cols-[52px_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-baseline">
                <span className="font-editorial text-[22px] italic text-ed-brand">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <Link to={`/admin/applications/${a.id}`} className="font-editorial text-[30px] leading-tight text-ed-ink no-underline hover:text-ed-brand">{a.organization_name}</Link>
                  <p className="m-0 mt-1 text-[14px] text-ed-muted">{CATEGORY[a.category] ?? a.category} · {a.country} · applied {day(a.created_at)}</p>
                </div>
                <p className="m-0 break-all font-mono text-[12px] text-ed-muted">{a.wallet_address}</p>
                <Link to={`/admin/applications/${a.id}`} className="text-[15px] font-medium text-ed-brand underline underline-offset-4">Open file →</Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
};

const CLAIM: Record<string, string> = { waiting: "Waiting to be claimed", claimed: "Claimed", reclaimed: "Taken back by the donor" };

const Gifts = () => {
  const q = useQuery({ queryKey: ["admin-donations"], queryFn: () => api.adminDonations(), enabled: useIsAdmin() });
  const rows = q.data ?? [];
  return (
    <>
      <PageHead folio="Review desk · Gifts" title="Every gift." lede="The latest 200 gifts in USDC, C4C and Bitcoin, newest first." />
      <section className={`${wrap} pb-24`}>
        {q.isLoading ? <Loading /> : rows.length === 0 ? <Empty text="No gifts yet." /> : (
          <ul className="m-0 list-none border-t border-ed-ink p-0">
            {rows.map((d) => (
              <li key={d.id} className="grid gap-x-8 gap-y-1 border-b border-ed-line py-4 md:grid-cols-[90px_minmax(0,1fr)_200px_auto] md:items-baseline">
                <span className="font-editorial text-[20px] text-ed-muted">{day(d.created_at)}</span>
                <span className="min-w-0">
                  <span className="block font-editorial text-[22px] leading-tight">{d.charity_name ?? "A charity"}</span>
                  {d.from_address && <span className="block break-all font-mono text-[11px] text-ed-muted">From {d.from_address}</span>}
                  {d.tx_hash && /^0x[0-9a-f]{64}$/i.test(d.tx_hash) && <a href={`${ARBISCAN}/tx/${d.tx_hash}`} target="_blank" rel="noopener noreferrer" className="block break-all font-mono text-[11px] text-ed-ink">{d.tx_hash}</a>}
                </span>
                <span className="text-[14px] text-ed-muted">
                  {d.status !== "confirmed" ? d.status : d.claim_state ? CLAIM[d.claim_state] ?? d.claim_state : "Arrived"}
                  {d.claim_fee ? <span className="block text-ed-brand">fee {money(d.claim_fee)}</span> : null}
                  {d.claim_tx_hash ? <a href={`${ARBISCAN}/tx/${d.claim_tx_hash}`} target="_blank" rel="noopener noreferrer" className="block underline underline-offset-4">claim transaction</a> : null}
                </span>
                <span className="text-right font-editorial text-[24px]">{d.symbol === "USDC" ? money(d.amount) : `${d.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${d.symbol}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
};

const BTC_STATUS: Record<string, string> = { awaiting_payment: "Waiting for Bitcoin", in_progress: "On its way", confirmed: "Confirmed", donated: "Delivered", refunded: "Refunded", failed: "Failed", approved: "Approved" };

const Bitcoin = () => {
  const q = useQuery({ queryKey: ["admin-btc"], queryFn: () => api.adminBtcOrders(), enabled: useIsAdmin() });
  const rows = (q.data ?? []).filter((o) => o.status !== "awaiting_payment" || (o.btc_received_sats ?? 0) > 0 || Date.now() - +new Date(o.created_at) < 7 * 86_400_000);
  return (
    <>
      <PageHead folio="Review desk · Bitcoin" title="Bitcoin gifts." lede="Each Bitcoin gift and where it is. Unpaid addresses older than a week are left out." />
      <section className={`${wrap} pb-24`}>
        {q.isLoading ? <Loading /> : rows.length === 0 ? <Empty text="No Bitcoin gifts yet." /> : (
          <ul className="m-0 list-none border-t border-ed-ink p-0">
            {rows.map((o) => (
              <li key={o.id} className="grid gap-x-8 gap-y-1 border-b border-ed-line py-4 md:grid-cols-[90px_minmax(0,1fr)_200px_auto] md:items-baseline">
                <span className="font-editorial text-[20px] text-ed-muted">{day(o.created_at)}</span>
                <span className="min-w-0">
                  <span className="block font-editorial text-[22px] leading-tight">{o.charity_name ?? "A charity"} <span className="text-[14px] text-ed-muted">· {o.mode === "vault" ? "to its vault" : o.mode === "relay" ? "relay" : "converted on Base"}</span></span>
                  {o.deposit_address && <span className="block break-all font-mono text-[11px] text-ed-muted">Address {o.deposit_address}</span>}
                  {o.btc_txid && <a href={`https://mempool.space/tx/${o.btc_txid}`} target="_blank" rel="noopener noreferrer" className="block break-all font-mono text-[11px] text-ed-ink">{o.btc_txid}</a>}
                </span>
                <span className={`font-editorial text-[18px] italic ${o.status === "failed" ? "text-destructive" : o.status === "donated" ? "text-ed-brand" : "text-ed-muted"}`}>{BTC_STATUS[o.status] ?? o.status}</span>
                <span className="text-right font-editorial text-[24px]">{o.btc_received_sats ? `${(o.btc_received_sats / 1e8).toFixed(8)} BTC` : o.btc != null ? `~${o.btc} BTC` : "—"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
};

const WalletChanges = () => {
  const { apps } = useAdminApps(useIsAdmin());
  const rows = (apps.data ?? []).filter((a) => a.pending_wallet);
  const done = (apps.data ?? []).flatMap((a) => (a.wallet_history ?? []).map((h) => ({ ...h, name: a.organization_name, id: a.id }))).sort((x, y) => +new Date(y.at) - +new Date(x.at));
  return (
    <>
      <PageHead folio="Review desk · Wallet changes" title="Payout wallet changes." lede="A charity asks for a new payout wallet by signing with it. Call the number on file before you switch it." />
      <section className={`${wrap} pb-16`}>
        <p className={`m-0 ${caps} text-ed-muted`}>Waiting</p>
        {apps.isLoading ? <Loading /> : rows.length === 0 ? <Empty text="None waiting." /> : (
          <ul className="m-0 mt-3 list-none border-t border-ed-ink p-0">
            {rows.map((a) => (
              <li key={a.id} className="grid gap-x-8 gap-y-3 border-b border-ed-line py-6 md:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <p className="m-0 font-editorial text-[30px] leading-tight">{a.organization_name}</p>
                  <p className="m-0 mt-2 break-all font-mono text-[12px] text-ed-muted">From {a.wallet_address}</p>
                  <p className="m-0 break-all font-mono text-[12px]">To&nbsp;&nbsp;&nbsp;{a.pending_wallet!.address}</p>
                  <p className="m-0 mt-2 text-[14px] text-ed-muted">Requested {day(a.pending_wallet!.requested_at)}{a.contact_phone ? ` · call ${a.contact_phone}` : ""}</p>
                </div>
                <Link to={`/admin/applications/${a.id}#wallet-change`} className="self-start text-[15px] font-medium text-ed-brand underline underline-offset-4">Review →</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {done.length > 0 && (
        <section className={`${wrap} pb-24`}>
          <p className={`m-0 ${caps} text-ed-muted`}>Switched</p>
          <ul className="m-0 mt-3 list-none border-t border-ed-ink p-0">
            {done.map((h) => (
              <li key={h.id + h.at} className="border-b border-ed-line py-4">
                <p className="m-0 font-editorial text-[22px]">{h.name}, {day(h.at)}</p>
                <p className="m-0 break-all font-mono text-[11px] text-ed-muted">{h.from} → {h.to}</p>
                {h.reason && <p className="m-0 mt-1 text-[14px] text-ed-muted">{h.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
};

export const AdminCharities = () => <AdminShell><Charities /></AdminShell>;
export const AdminGifts = () => <AdminShell><Gifts /></AdminShell>;
export const AdminBitcoin = () => <AdminShell><Bitcoin /></AdminShell>;
export const AdminWalletChanges = () => <AdminShell><WalletChanges /></AdminShell>;
