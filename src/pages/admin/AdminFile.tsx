// One application's file (Figma "Admin — Option A · 2"): the record on the left, the checks with what was found on
// the right, the decision under them, and any payout-wallet change.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { api, type CharityCheck } from "@/lib/api";
import { ARBISCAN } from "@/lib/tokens";
import { Folio, wrap } from "@/components/site/editorial";
import { AdminShell, CATEGORY, caps, day } from "./shell";
import RouteReview from "./RouteReview";

const ROUTE_NAME: Record<string, string> = { irs_listed: "IRS-listed", group_exemption: "Group exemption", church: "Church, §508(c)(1)(A)", fiscal_sponsor: "Fiscal sponsor" };
// Route confirmations are recorded in the route review below, not with a written override.
const CONFIRMED_BELOW = new Set(["group_inclusion", "sponsor_agreement"]);

const STATUS: Record<string, string> = { pending: "In review", under_review: "In review", approved: "Approved and listed", rejected: "Not approved" };
const bar = "flex w-full items-center justify-between bg-ed-brand px-7 py-5 text-left text-[17px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-50";

const Mark = ({ c }: { c: CharityCheck }) =>
  c.ok ? <span className="text-ed-brand" aria-label="Done">✓</span>
    : c.kind === "required" ? <span className="text-ed-muted" aria-label="Not yet">—</span>
    : c.kind === "review" ? <span className="text-[#8A5A14]" aria-label="Needs your judgment">!</span>
    : <span className="text-ed-muted" aria-label="Advice">i</span>;

const File = () => {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const isAdmin = !!user?.roles.includes("admin");
  const qc = useQueryClient();
  const { toast } = useToast();
  const [notes, setNotes] = useState("");
  const [confirmHow, setConfirmHow] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const app = useQuery({ queryKey: ["admin-app", id], queryFn: () => api.adminApplication(id), enabled: isAdmin });
  const chk = useQuery({ queryKey: ["admin-check", id], queryFn: async () => (await api.adminChecks([id]))[0] ?? null, enabled: isAdmin });

  if (app.isLoading) return <div className={`${wrap} py-24`}><Loader2 className="h-6 w-6 animate-spin text-ed-brand" /></div>;
  const a = app.data;
  if (!a) return <div className={`${wrap} py-24`}><p className="m-0 font-editorial text-[32px]">No such file.</p><Link to="/admin">← Back to the queue</Link></div>;

  const checks = chk.data?.checks ?? [];
  const required = checks.filter((c) => c.kind === "required" && !c.ok);
  const review = checks.filter((c) => c.kind === "review" && !c.ok);
  const open = a.status === "pending" || a.status === "under_review";
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["admin-app", id] }); await qc.invalidateQueries({ queryKey: ["admin-check", id] }); await qc.invalidateQueries({ queryKey: ["admin-apps"] }); await qc.invalidateQueries({ queryKey: ["admin-overview"] }); };
  const act = async (f: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await f(); toast({ title: done }); await refresh(); setNotes(""); setRejecting(false); setConfirmHow(""); }
    catch (e) { toast({ title: "Not done", description: e instanceof Error ? e.message : String(e), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const approve = () => act(() => api.setApplicationStatus(a.id, "approved", review.length ? notes.trim() : undefined, notes.trim() || undefined), `${a.organization_name} is approved and listed.`);
  const reject = () => act(() => api.setApplicationStatus(a.id, "rejected", undefined, notes.trim()), "Marked not approved.");
  const switchWallet = (yes: boolean) => act(() => api.adminWalletChange(a.id, yes, confirmHow.trim()), yes ? "Payout wallet switched." : "Wallet change refused.");

  const addr = [a.address_line1, a.address_line2, `${a.city}${a.state_province ? `, ${a.state_province}` : ""} ${a.postal_code}`, a.country].filter(Boolean).join(", ");
  const record: [string, string | null][] = [
    ["Legal name", a.organization_name],
    [a.tax_id ? "EIN" : "Registration", a.tax_id ?? a.registration_number],
    ["Address", addr],
    ["Website", a.website],
    ["Contact", a.contact_name],
    ["Email", [a.contact_email, a.contact_phone].filter(Boolean).join(" · ")],
    ["Route", a.route && a.route !== "irs_listed" ? ROUTE_NAME[a.route] : null],
    ["Denomination", a.group_exemption ? `${a.group_exemption.central_name} · EIN ${a.group_exemption.central_ein} · GEN ${a.group_exemption.gen}` : null],
    ["Sponsor", a.fiscal_sponsor ? `${a.fiscal_sponsor.sponsor_name} · EIN ${a.fiscal_sponsor.sponsor_ein}` : null],
    ["Church", a.church ? [a.church.kind === "integrated_auxiliary" ? `Auxiliary of ${a.church.affiliated_church}` : a.church.kind === "convention" ? "Convention of churches" : "Church", a.church.service_schedule, a.church.worship_address].filter(Boolean).join(" · ") : null],
    ["Statement", a.church?.statement ? `Signed by ${a.church.statement.name}, ${a.church.statement.title}, ${day(a.church.statement.at)}` : null],
    ["Listed until", a.route_expires_at ? day(a.route_expires_at) : null],
    ["Annual budget", a.annual_budget],
    ["Heard of us", a.how_heard_about_us],
  ];
  const reviewNeedsReason = open && review.length > 0 && notes.trim().length < 20;

  return (
    <>
      <section className={`${wrap} pt-10`}>
        <Link to="/admin" className="text-[15px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">← Back to the queue</Link>
        <div className="mt-8 grid gap-10 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-6">
            <Folio>Applied {day(a.created_at)} · {CATEGORY[a.category] ?? a.category} · {a.country}</Folio>
            <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.95] tracking-[-0.02em] md:text-[96px]">{a.organization_name}</h1>
            <p className={`m-0 mt-4 font-editorial text-[22px] italic ${a.status === "approved" ? "text-ed-brand" : a.status === "rejected" ? "text-destructive" : "text-ed-muted"}`}>{STATUS[a.status] ?? a.status}</p>
            <Link to={`/admin/as/${a.id}`} className="mt-4 inline-block text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">See it as the charity sees it →</Link>
          </div>
          <blockquote className="m-0 font-editorial text-[24px] italic leading-[1.4] text-[#3A352F] md:col-span-6 md:pt-8 md:text-[28px]">“{a.mission_statement}”</blockquote>
        </div>
      </section>

      <section className={`${wrap} grid gap-14 pb-4 pt-16 md:grid-cols-12 md:gap-8`}>
        {/* The record */}
        <div className="md:col-span-5">
          <p className={`m-0 border-t border-ed-ink pt-4 ${caps} text-ed-muted`}>The record</p>
          <dl className="m-0 mt-2">
            {record.filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[130px_minmax(0,1fr)] gap-4 border-b border-ed-line py-3.5">
                <dt className="text-[14px] text-ed-muted">{k}</dt>
                <dd className="m-0 break-words font-editorial text-[21px] leading-snug">{k === "Website" ? <a href={/^https?:/i.test(v!) ? v! : `https://${v}`} target="_blank" rel="noopener noreferrer">{v}</a> : v}</dd>
              </div>
            ))}
          </dl>
          <p className={`m-0 mt-8 ${caps} text-ed-muted`}>Payout wallet</p>
          <p className="m-0 mt-2 break-all font-mono text-[14px]">{a.wallet_address}</p>
          <a href={`${ARBISCAN}/address/${a.wallet_address}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[14px] text-ed-ink underline underline-offset-4">View on Arbiscan →</a>
          {(a.wallet_history ?? []).length > 0 && (
            <div className="mt-6">
              <p className={`m-0 ${caps} text-ed-muted`}>Earlier wallets</p>
              {a.wallet_history!.map((h) => <p key={h.at} className="m-0 mt-2 break-all font-mono text-[12px] text-ed-muted">{h.from} → {h.to}, {day(h.at)}</p>)}
            </div>
          )}
        </div>

        {/* The checks and the decision */}
        <div className="md:col-span-6 md:col-start-7">
          <p className={`m-0 border-t border-ed-ink pt-4 ${caps} text-ed-muted`}>The checks</p>
          {chk.isLoading ? <p className="m-0 mt-4 font-editorial text-[20px] italic text-ed-muted">Checking…</p> : (
            <ul className="m-0 mt-2 list-none p-0">
              {checks.map((c) => (
                <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-ed-line py-4">
                  <span>
                    <span className="block font-editorial text-[24px] leading-tight">{c.label}</span>
                    {c.detail && <span className="mt-1 block text-[14px] leading-[1.5] text-ed-muted">{c.detail}</span>}
                    {!c.ok && c.kind === "review" && <span className="mt-1 block text-[13px] text-[#8A5A14]">{CONFIRMED_BELOW.has(c.key) ? "Confirm it in the route review below." : "Your judgment: approve with a written reason if you’ve checked it yourself."}</span>}
                    {!c.ok && c.kind === "required" && c.key === "church_review" && <span className="mt-1 block text-[13px] text-[#8A5A14]">Complete the church review below. A written reason can’t approve a church.</span>}
                    {c.kind === "advice" && <span className="mt-1 block text-[13px] text-ed-muted">Advice only.</span>}
                  </span>
                  <span className="font-editorial text-[26px]"><Mark c={c} /></span>
                </li>
              ))}
            </ul>
          )}
          {chk.data?.approval_override && (
            <p className="m-0 mt-4 border-l-2 border-ed-brand pl-4 text-[14px] text-[#3A352F]">Approved with a reason on {day(chk.data.approval_override.at)}: {chk.data.approval_override.reason}</p>
          )}

          {open && (
            <div className="mt-12">
              <p className={`m-0 border-t border-ed-ink pt-4 ${caps} text-ed-muted`}>Your decision</p>
              <p className="m-0 mt-4 font-editorial text-[24px] leading-[1.35]">
                {required.length ? `Not ready: ${required.map((c) => c.label.toLowerCase()).join("; ")}.`
                  : review.length ? "Everything required is in. A check needs your judgment: write what you checked to approve."
                  : `Everything is in. Approving lists ${a.organization_name} on the site and emails ${a.contact_name.split(" ")[0]}.`}
              </p>
              <label className="mt-6 block">
                <span className="sr-only">Notes</span>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4}
                  placeholder={review.length ? "What you checked, for example the charity-register link (kept on file)…" : "What you checked (kept on file)…"}
                  className="w-full border border-ed-line bg-transparent p-4 text-[15px] leading-[1.6] outline-none focus:border-ed-ink" />
              </label>
              <button type="button" disabled={busy || required.length > 0 || reviewNeedsReason} onClick={approve} className={`mt-5 ${bar}`}>
                <span className="inline-flex items-center gap-2">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Approve and list {a.organization_name}</span>
                <span className="font-editorial text-[26px] italic" aria-hidden="true">→</span>
              </button>
              {reviewNeedsReason && !required.length && <p className="m-0 mt-2 text-[13px] text-[#8A5A14]">Write at least a sentence about what you checked to approve.</p>}
              {!rejecting ? (
                <button type="button" onClick={() => setRejecting(true)} className="mt-5 text-[15px] text-destructive underline underline-offset-4">Not approved, with a reason →</button>
              ) : (
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
                  <button type="button" disabled={busy || notes.trim().length < 10} onClick={reject} className="border border-destructive px-5 py-3 text-[15px] font-medium text-destructive hover:bg-destructive hover:text-white disabled:opacity-50">Mark not approved</button>
                  <span className="text-[13px] text-ed-muted">{notes.trim().length < 10 ? "Write the reason in the notes first." : "The charity gets an email with your reason."}</span>
                  <button type="button" onClick={() => setRejecting(false)} className="text-[14px] text-ed-ink underline underline-offset-4">Cancel</button>
                </div>
              )}
              <p className="m-0 mt-6 text-[14px] text-ed-muted">The charity gets an email either way. Approval lists them on the site the same minute.</p>
            </div>
          )}

          {a.pending_wallet && (
            <div id="wallet-change" className="mt-14 scroll-mt-10">
              <p className={`m-0 border-t border-ed-ink pt-4 ${caps} text-ed-muted`}>Payout wallet change · requested {day(a.pending_wallet.requested_at)}</p>
              <p className="m-0 mt-4 break-all font-mono text-[13px] text-ed-muted">From {a.wallet_address}</p>
              <p className="m-0 break-all font-mono text-[13px]">To&nbsp;&nbsp;&nbsp;{a.pending_wallet.address}</p>
              <p className="m-0 mt-4 text-[15px] leading-[1.6] text-[#3A352F]">The new wallet signed for itself. Call the number on file{a.contact_phone ? ` (${a.contact_phone})` : ""} before you switch, so no one can redirect the charity’s gifts.</p>
              <textarea value={confirmHow} onChange={(e) => setConfirmHow(e.target.value)} rows={3} placeholder="How you confirmed it with the charity (kept on file)…"
                className="mt-4 w-full border border-ed-line bg-transparent p-4 text-[15px] outline-none focus:border-ed-ink" />
              <div className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3">
                <button type="button" disabled={busy || confirmHow.trim().length < 10} onClick={() => switchWallet(true)} className="inline-flex items-center gap-4 bg-ed-brand px-6 py-4 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:opacity-50">Switch the payout wallet <span aria-hidden="true">→</span></button>
                <button type="button" disabled={busy} onClick={() => switchWallet(false)} className="text-[15px] text-destructive underline underline-offset-4">Refuse the change</button>
              </div>
            </div>
          )}
        </div>
      </section>
      <section className={`${wrap} pb-20 pt-10`}>
        <RouteReview a={a} onDone={refresh} />
      </section>
    </>
  );
};

const AdminFile = () => <AdminShell><File /></AdminShell>;
export default AdminFile;
