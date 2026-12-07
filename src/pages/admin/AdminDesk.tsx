// The review desk (Figma "Admin — Option A · 1"): figures, the queue with a mark per check, and payout-wallet changes.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { api, type CharityCheck } from "@/lib/api";
import { Folio, SectionTitle, wrap } from "@/components/site/editorial";
import { AdminShell, CATEGORY, ageDays, caps, day, money, useAdminApps } from "./shell";
import desk from "@/assets/photos/desk.webp";

const mark = (c?: CharityCheck) =>
  !c ? <span className="text-ed-muted">n/a</span>
    : c.ok ? <span className="text-ed-brand" aria-label="Done">✓</span>
    : c.kind === "required" ? <span className="text-ed-muted" aria-label="Not yet">—</span>
    : <span className="text-[#8A5A14]" aria-label="Needs review">!</span>;

const Desk = () => {
  const { user } = useAuth();
  const isAdmin = !!user?.roles.includes("admin");
  const { apps, checks } = useAdminApps(isAdmin);
  const overview = useQuery({ queryKey: ["admin-overview"], queryFn: () => api.adminOverview(), enabled: isAdmin, refetchInterval: 60_000 });
  const list = apps.data ?? [];
  const queue = list.filter((a) => a.status === "pending" || a.status === "under_review").sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  const changes = list.filter((a) => a.pending_wallet);
  // Our own test listings, for following a gift from both sides.
  const tests = list.filter((a) => /\(internal test\)/i.test(a.organization_name));
  const o = overview.data;
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const flagged = queue.filter((a) => (checks[a.id]?.checks ?? []).some((c) => c.kind === "review" && !c.ok));
  const sentence = `${queue.length === 0 ? "Nothing is waiting" : `${queue.length === 1 ? "One application is" : `${["", "", "Two", "Three", "Four", "Five"][queue.length] || queue.length} applications are`} waiting`}.${changes.length ? ` ${changes.length === 1 ? "One charity has" : `${changes.length} charities have`} asked to change a payout wallet.` : ""}`;
  const figs: [string, string][] = [
    [o ? String(o.in_review) : "—", "In review"],
    [o ? String(o.listed) : "—", "Charities listed"],
    [o ? money(o.usdc_waiting) : "—", "Waiting to be claimed"],
    [o ? money(o.fees_month ?? 0) : "—", "Fees this month"],
    [o ? String(o.btc_open) : "—", "Bitcoin gifts open"],
  ];

  return (
    <>
      <section className={`${wrap} grid gap-10 pb-14 pt-14 md:grid-cols-12 md:gap-8 md:pt-20`}>
        <div className="md:col-span-6">
          <Folio>Foundation review · {today}</Folio>
          <h1 className="m-0 mt-4 font-editorial text-[64px] leading-[0.94] tracking-[-0.02em] md:text-[104px]">The review<br />desk.</h1>
          <p className="m-0 mt-6 max-w-[560px] font-editorial text-[26px] leading-[1.35] text-[#3A352F] md:text-[28px]">{apps.isLoading ? "Opening the files…" : sentence}</p>
          {tests.length > 0 && (
            <p className="m-0 mt-6 text-[15px] text-ed-muted">
              Test charity:{" "}
              {tests.map((t, i) => (
                <span key={t.id}>{i > 0 && " · "}<Link to={`/admin/as/${t.id}`} className="font-medium text-ed-brand underline underline-offset-4">see {t.organization_name} as the charity sees it →</Link></span>
              ))}
            </p>
          )}
        </div>
        <figure className="m-0 md:col-span-5 md:col-start-8">
          <img src={desk} alt="Folders, a rubber stamp and a mug of tea on an oak desk" className="block aspect-[3/2] w-full object-cover" />
          <figcaption className="mt-3 font-editorial text-[15px] italic text-ed-muted">Folders, a stamp, tea.</figcaption>
        </figure>
      </section>

      <section className={`${wrap} pb-16`}>
        <div className="grid grid-cols-2 border-y border-ed-ink md:grid-cols-5">
          {figs.map(([v, l], i) => (
            <div key={l} className={`py-6 ${i % 2 ? "pl-5" : ""} ${i ? "md:border-l md:border-ed-line md:pl-6" : ""} ${i > 1 ? "border-t border-ed-line md:border-t-0" : ""}`}>
              <p className="m-0 font-editorial text-[44px] leading-none md:text-[60px]">{v}</p>
              <p className={`m-0 mt-3 ${caps} text-ed-muted`}>{l}</p>
            </div>
          ))}
        </div>
        {o && <p className="m-0 mt-3 font-editorial text-[17px] italic text-ed-muted">{money(o.usdc_claimed_month)} claimed by charities this month. {money(o.fees_all_time ?? 0)} in fees since launch, read from each claim on Arbitrum.</p>}
      </section>

      <section className={`${wrap} pb-20`}>
        <SectionTitle n="No. 01" title="Waiting for you" />
        {apps.isLoading ? <p className="m-0 mt-6 font-editorial text-[22px] italic text-ed-muted">Loading…</p> : queue.length === 0 ? (
          <p className="m-0 mt-6 font-editorial text-[24px] italic text-ed-muted">Nothing waiting. New applications appear here.</p>
        ) : (
          <>
          <ol className="m-0 mt-2 list-none p-0 md:hidden">
            {queue.map((a, i) => {
              const cs = checks[a.id]?.checks ?? [];
              const get = (k: string) => cs.find((c) => c.key === k);
              return (
                <li key={a.id} className="border-t border-ed-line py-5">
                  <span className="font-editorial text-[20px] italic text-ed-brand">{String(i + 1).padStart(2, "0")}</span>
                  <Link to={`/admin/applications/${a.id}`} className="mt-1 block font-editorial text-[28px] leading-tight text-ed-ink no-underline">{a.organization_name}</Link>
                  <p className="m-0 mt-1 text-[14px] text-ed-muted">{CATEGORY[a.category] ?? a.category} · {a.country} · applied {day(a.created_at)}</p>
                  <p className="m-0 mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
                    <span>Wallet <span className="font-editorial text-[18px]">{mark(get("wallet"))}</span></span>
                    <span>Business <span className="font-editorial text-[18px]">{mark(get("kyb"))}</span></span>
                    <span>IRS / register <span className="font-editorial text-[18px]">{mark(get("irs") ?? get("registry"))}</span></span>
                  </p>
                  <Link to={`/admin/applications/${a.id}`} className="mt-3 inline-block text-[15px] font-medium text-ed-brand underline underline-offset-4">Open file →</Link>
                </li>
              );
            })}
          </ol>
          <div className="hidden md:block">
            <table className="mt-2 w-full border-collapse text-left">
              <thead>
                <tr className={`${caps} text-ed-muted`}>
                  <th className="py-4 font-medium" colSpan={2}><span className="sr-only">Charity</span></th>
                  <th className="w-[90px] py-4 font-medium">Wallet</th>
                  <th className="w-[100px] py-4 font-medium">Business</th>
                  <th className="w-[100px] py-4 font-medium">IRS / register</th>
                  <th className="w-[100px] py-4 font-medium">Waiting</th>
                  <th className="w-[110px] py-4"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {queue.map((a, i) => {
                  const cs = checks[a.id]?.checks ?? [];
                  const get = (k: string) => cs.find((c) => c.key === k);
                  const age = ageDays(a.created_at);
                  return (
                    <tr key={a.id} className="border-t border-ed-line align-top">
                      <td className="w-[52px] py-5 font-editorial text-[22px] italic text-ed-brand">{String(i + 1).padStart(2, "0")}</td>
                      <td className="py-5 pr-6">
                        <Link to={`/admin/applications/${a.id}`} className="font-editorial text-[30px] leading-tight text-ed-ink no-underline hover:text-ed-brand">{a.organization_name}</Link>
                        <p className="m-0 mt-1 text-[14px] text-ed-muted">{CATEGORY[a.category] ?? a.category} · {a.country} · applied {day(a.created_at)}</p>
                      </td>
                      <td className="py-5 font-editorial text-[24px]">{mark(get("wallet"))}</td>
                      <td className="py-5 font-editorial text-[24px]">{mark(get("kyb"))}</td>
                      <td className="py-5 font-editorial text-[24px]">{mark(get("irs") ?? get("registry"))}</td>
                      <td className="py-5 font-editorial text-[20px] italic text-ed-muted">{age === 0 ? "today" : `${age} day${age === 1 ? "" : "s"}`}</td>
                      <td className="py-5 text-right"><Link to={`/admin/applications/${a.id}`} className="text-[15px] font-medium text-ed-brand underline underline-offset-4">Open file →</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {flagged.length > 0 && (
          <p className="m-0 border-t border-ed-line pt-4 text-[14px] text-[#8A5A14]">
            ! A check needs your judgment (for example, the EIN isn’t on the IRS list, or the charity register still needs checking). Open the file to decide.
          </p>
        )}
      </section>

      <section className={`${wrap} pb-24`}>
        <SectionTitle n="No. 02" title="Payout wallet changes" />
        {changes.length === 0 ? <p className="m-0 mt-6 font-editorial text-[22px] italic text-ed-muted">None waiting.</p> : (
          <ul className="m-0 mt-2 list-none p-0">
            {changes.map((a) => (
              <li key={a.id} className="grid gap-x-8 gap-y-3 border-b border-ed-line py-6 md:grid-cols-[minmax(0,1fr)_340px_auto]">
                <div className="min-w-0">
                  <p className="m-0 font-editorial text-[30px] leading-tight">{a.organization_name}</p>
                  <p className="m-0 mt-2 break-all font-mono text-[12px] text-ed-muted">From {a.wallet_address}</p>
                  <p className="m-0 break-all font-mono text-[12px] text-ed-ink">To&nbsp;&nbsp;&nbsp;{a.pending_wallet!.address}</p>
                </div>
                <p className="m-0 text-[15px] leading-[1.55] text-[#3A352F]">Confirm by phone with the number on file before switching. Requested {day(a.pending_wallet!.requested_at)}.</p>
                <Link to={`/admin/applications/${a.id}#wallet-change`} className="self-start text-[15px] font-medium text-ed-brand underline underline-offset-4">Review →</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
};

const AdminDesk = () => <AdminShell><Desk /></AdminShell>;
export default AdminDesk;
