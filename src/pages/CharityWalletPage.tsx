// The charity's wallet (owner-approved Figma "Wallet — Option B", 2026-12-07): a photo spread with the address set
// large, then Receive / Hold / Move, the ledger, Bitcoin payouts and a payout-wallet change.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ReadOnly, ViewAsBanner, ViewAsProvider } from "@/lib/viewAs";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { thirdwebConfigured } from "@/lib/c4c";
import { getWalletBalances, ARBISCAN, SHADOWZDEX_URL } from "@/lib/tokens";
import SitePage from "@/components/site/SitePage";
import { Folio, SectionTitle, wrap } from "@/components/site/editorial";
import BtcPayoutCard from "@/components/BtcPayoutCard";
import WalletChange from "@/components/wallet/WalletChange";
import keys from "@/assets/photos/keys.webp";

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
const day = (d: string | number) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const CharityWalletPage = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!loading && !user) navigate("/auth"); }, [user, loading, navigate]);

  const viewAs = useParams().id ?? null; // /admin/as/:id/wallet: the review desk viewing this charity's wallet page
  const apps = useQuery({ queryKey: ["my-applications", viewAs], queryFn: () => (viewAs ? api.adminApplication(viewAs).then((a) => [a]) : api.myApplications()), enabled: !!user });
  const app = (apps.data ?? []).find((a) => a.status === "approved" && a.wallet_address) ?? (apps.data ?? []).find((a) => a.wallet_address);
  const address = app?.wallet_address ?? "";

  const balances = useQuery({ queryKey: ["charity-balances", address], queryFn: () => getWalletBalances(address), enabled: thirdwebConfigured && !!address, staleTime: 30_000, refetchInterval: 60_000 });
  const gifts = useQuery({ queryKey: ["usdc-gifts", app?.id], queryFn: () => api.usdcGifts(app!.id), enabled: !!app && app.status === "approved", staleTime: 30_000 });
  const alerts = useQuery({ queryKey: ["alerts", viewAs], queryFn: () => (viewAs ? api.adminAlerts(viewAs) : api.alerts()), enabled: !!user, staleTime: 30_000 });

  if (loading || apps.isLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-ed-bg"><Loader2 className="h-8 w-8 animate-spin text-ed-brand" /></div>;
  }
  if (!app || !address) {
    return (
      <SitePage>
        <section className={`${wrap} py-24`}>
          <Folio>Wallet</Folio>
          <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.98] md:text-[88px]">No wallet on file yet.</h1>
          <p className="m-0 mt-6 max-w-[560px] text-[18px] leading-[1.65] text-[#3A352F]">Your payout wallet is set in step four of the application.</p>
          <Link to="/apply" className="mt-8 inline-block text-[17px] font-medium text-ed-brand underline underline-offset-[5px]">Continue your application →</Link>
        </section>
      </SitePage>
    );
  }

  const bal = (sym: string) => balances.data?.find((b) => b.symbol === sym)?.balance;
  const waiting = (gifts.data?.gifts ?? []).filter((g) => g.state === "waiting");
  const waitingTotal = waiting.reduce((s, g) => s + g.amount, 0);
  const t = gifts.data?.terms;
  const locked = t ? Number(BigInt(t.locked) / 10n ** 18n) : 0;
  const lockActive = !!t && locked > 0 && t.lock_end * 1000 > Date.now();
  const ledger = (alerts.data?.alerts ?? []).filter((a) => a.application_id === app.id).slice(0, 12);
  const groups = [address.slice(0, 10), address.slice(10, 20), address.slice(20, 30), address.slice(30)];
  const copy = async () => { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const fig = (v: number | undefined, f: (n: number) => string) => (!thirdwebConfigured ? "—" : v == null ? "…" : f(v));
  const row = "border-t border-ed-line py-5";

  return (
    <ViewAsProvider value={viewAs}>
    {viewAs && <ViewAsBanner id={viewAs} name={app.organization_name} />}
    <ReadOnly on={!!viewAs}>
    <SitePage>
      {viewAs && <div className="mx-auto max-w-[1440px] px-6 pt-4 md:px-[6.6%]"><Link to={`/admin/as/${viewAs}`} className="text-[15px] underline underline-offset-4">← Its dashboard</Link></div>}
      {/* The spread: photo bleeding off the left, the address set like a cheque number */}
      <section className="grid md:grid-cols-[minmax(0,44%)_minmax(0,1fr)]">
        <figure className="m-0">
          <img src={keys} alt="Two old brass keys on linen beside a wooden box" className="block aspect-[4/5] w-full object-cover md:aspect-auto md:h-[720px]" />
          <figcaption className="mt-3 px-6 font-editorial text-[16px] italic text-ed-muted md:px-10">Two keys, kept apart.</figcaption>
        </figure>
        <div className="px-6 py-12 md:px-[10%] md:py-20">
          <Folio>{app.organization_name} · Wallet</Folio>
          <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.95] tracking-[-0.02em] md:text-[88px]">Yours,<br />and only yours.</h1>
          <p className="m-0 mt-6 max-w-[520px] text-[18px] leading-[1.6] text-[#3A352F]">
            The wallet that receives your gifts belongs to your organization. We never hold its keys and can’t move what’s in it. Gifts arrive on Arbitrum.
          </p>
          <div className="mt-10 grid gap-6 border-t border-ed-ink pt-5 sm:grid-cols-[minmax(0,1fr)_128px]">
            <div>
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your address</p>
              <p className="m-0 mt-3 font-mono text-[20px] leading-[1.55] md:text-[24px]" aria-label={address}>
                {groups[0]} {groups[1]}<br />{groups[2]} {groups[3]}
              </p>
              <div className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
                <button type="button" onClick={copy} className="text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">{copied ? "Copied" : "Copy address →"}</button>
                <a href={`${ARBISCAN}/address/${address}`} target="_blank" rel="noopener noreferrer" className="text-[16px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">View on Arbiscan →</a>
              </div>
            </div>
            <figure className="m-0">
              <QRCodeSVG value={address} size={128} bgColor="#F2EEE7" fgColor="#1D1B18" level="M" />
              <figcaption className="mt-2 font-editorial text-[15px] italic text-ed-muted">Scan to send</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* Receive / Hold / Move */}
      <section className={`${wrap} pb-20 pt-16`}>
        <div className="grid gap-14 md:grid-cols-3 md:gap-12">
          <div className="border-t border-ed-ink pt-5">
            <Folio>No. 01</Folio>
            <h2 className="m-0 mt-2 font-editorial text-[44px] leading-none">Receive</h2>
            <div className="mt-8">
              <div className={row}><p className="m-0 font-editorial text-[24px]">USDC on Arbitrum</p><p className="m-0 mt-1 text-[15px] text-ed-muted">Waits under your wallet until you claim it; 97.5% comes to you.</p></div>
              <div className={row}><p className="m-0 font-editorial text-[24px]">C4C on Arbitrum</p><p className="m-0 mt-1 text-[15px] text-ed-muted">Arrives whole, straight to this wallet.</p></div>
              <div className={`${row} border-b`}><p className="m-0 font-editorial text-[24px]">Bitcoin</p><p className="m-0 mt-1 text-[15px] text-ed-muted">Paid out the way you choose below. <a href="#bitcoin" className="text-ed-brand underline underline-offset-4">Choose →</a></p></div>
            </div>
          </div>
          <div className="border-t border-ed-ink pt-5">
            <Folio>No. 02</Folio>
            <h2 className="m-0 mt-2 font-editorial text-[44px] leading-none">Hold</h2>
            <div className="mt-8">
              <div className={row}><p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">USDC</p><p className="m-0 mt-1 font-editorial text-[48px] leading-none">{fig(bal("USDC"), money)}</p></div>
              <div className={row}><p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">C4C</p><p className="m-0 mt-1 font-editorial text-[48px] leading-none">{fig(bal("C4C"), count)}</p></div>
              <div className={`${row} border-b`}><p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Waiting to claim</p><p className="m-0 mt-1 font-editorial text-[48px] leading-none">{gifts.data ? money(waitingTotal) : "—"}</p>
                {waiting.length > 0 && <Link to={viewAs ? `/admin/as/${viewAs}#gifts` : "/dashboard#gifts"} className="mt-2 inline-block text-[15px] font-medium text-ed-brand underline underline-offset-4">Claim {waiting.length === 1 ? "it" : `all ${waiting.length}`} →</Link>}
              </div>
            </div>
            {t && (
              <p className="m-0 mt-4 font-editorial text-[17px] italic text-ed-brand">
                {t.has_discount
                  ? `${count(locked)} C4C locked until ${new Date(t.lock_end * 1000).toLocaleDateString("en-US", { month: "short", year: "numeric" })}, so your fee is ${(t.discount_fee_bps / 100).toFixed(1).replace(/\.0$/, "")}%.`
                  : lockActive ? `${count(locked)} C4C locked. Lock ${count(Number(BigInt(t.discount_min_locked) / 10n ** 18n))} for a ${(t.discount_fee_bps / 100).toFixed(1).replace(/\.0$/, "")}% fee.` : `Lock ${count(Number(BigInt(t.discount_min_locked) / 10n ** 18n))} C4C and your fee drops to ${(t.discount_fee_bps / 100).toFixed(1).replace(/\.0$/, "")}%.`}
              </p>
            )}
          </div>
          <div className="border-t border-ed-ink pt-5">
            <Folio>No. 03</Folio>
            <h2 className="m-0 mt-2 font-editorial text-[44px] leading-none">Move</h2>
            <div className="mt-8">
              <div className={row}><p className="m-0 font-editorial text-[24px]">Convert C4C to USDC</p><a href={SHADOWZDEX_URL} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[15px] font-medium text-ed-brand underline underline-offset-4">Convert →</a></div>
              <div className={row}><p className="m-0 font-editorial text-[24px]">Send to your bank</p><p className="m-0 mt-1 text-[15px] text-ed-muted">Coming soon</p></div>
              <div className={`${row} border-b`}><p className="m-0 font-editorial text-[24px]">Change payout wallet</p><a href="#change" className="mt-1 inline-block text-[15px] font-medium text-ed-brand underline underline-offset-4">Request a change →</a></div>
            </div>
            <p className="m-0 mt-4 text-[14px] leading-[1.6] text-ed-muted">A payout-wallet change is checked by phone before it switches, so no one can redirect your gifts.</p>
          </div>
        </div>
      </section>

      {/* Ledger */}
      <section className={`${wrap} pb-20`}>
        <SectionTitle n="No. 04" title="The ledger" />
        {ledger.length === 0 ? (
          <p className="m-0 mt-6 font-editorial text-[22px] italic text-ed-muted">Nothing yet. Each gift and claim is written here as it happens.</p>
        ) : (
          <ul className="m-0 mt-6 list-none border-t border-ed-line p-0">
            {ledger.map((a) => (
              <li key={a.id} className="grid gap-x-8 gap-y-1 border-b border-ed-line py-4 md:grid-cols-[110px_minmax(0,1fr)_auto] md:items-baseline">
                <span className="font-editorial text-[20px] text-ed-muted">{day(a.created_at)}</span>
                <span><span className="block text-[16px]">{a.title}</span><span className="block text-[14px] text-ed-muted">{a.body}</span></span>
                {a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" className="text-[15px] text-ed-ink underline decoration-ed-line underline-offset-4">Details →</a> : <span />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Bitcoin payouts and a payout-wallet change */}
      <section className={`${wrap} grid gap-16 pb-24 md:grid-cols-2 md:gap-12`}>
        <div id="bitcoin" className="scroll-mt-10">
          <BtcPayoutCard application={{ ...app, wallet_address: address }} />
        </div>
        <div id="change" className="scroll-mt-10 border-t border-ed-ink pt-5">
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">No. 06</p>
          <h2 className="m-0 mb-6 mt-2 font-editorial text-[32px] leading-tight">Change your payout wallet</h2>
          <WalletChange application={app} />
        </div>
      </section>
    </SitePage>
    </ReadOnly>
    </ViewAsProvider>
  );
};

export default CharityWalletPage;
