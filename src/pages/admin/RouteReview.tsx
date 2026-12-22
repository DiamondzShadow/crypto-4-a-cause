// The reviewer's part of an approval route (Figma "Approval routes · 3", node 111:7): confirm a congregation is in its
// denomination's group exemption, confirm a fiscal sponsorship agreement, or complete the church review against the
// IRS's characteristics of a church. The server checks every input (server/src/charityRoutes.ts routeReview).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api, type AdminApplication } from "@/lib/api";
import { caps, day } from "./shell";

const btn = "inline-flex items-center gap-2 bg-ed-ink px-5 py-3.5 text-[15px] font-medium text-[#FBFAF7] hover:bg-black disabled:cursor-not-allowed disabled:opacity-50";
const field = "w-full border border-ed-line bg-[#FBFAF7] p-4 text-[15px] leading-[1.6] outline-none focus:border-ed-ink";

function Confirm({ a, kind, title, hint, done, onDone }: { a: AdminApplication; kind: "group_inclusion" | "sponsor_agreement"; title: string; hint: string; done?: { note: string; at: string } | null; onDone: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { await api.adminRouteReview(a.id, { kind, confirmed: true, note: note.trim() }); setNote(""); await onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <p className="m-0 mt-4 font-editorial text-[26px] leading-tight">{title}</p>
      {done ? (
        <p className="m-0 mt-3 border-l-2 border-ed-brand pl-4 text-[15px] text-[#3A352F]">Confirmed {day(done.at)}: {done.note}</p>
      ) : <p className="m-0 mt-2 text-[15px] text-ed-muted">{hint}</p>}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What you checked, for example the directory page or who you spoke to (kept on file)…" className={`mt-4 ${field}`} />
      <button type="button" onClick={save} disabled={busy || note.trim().length < 20} className={`mt-4 ${btn}`}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}{done ? "Confirm again" : "Confirm it"} →
      </button>
      {err && <p className="m-0 mt-2 text-[14px] text-destructive">{err}</p>}
    </div>
  );
}

function ChurchReview({ a, onDone }: { a: AdminApplication; onDone: () => Promise<void> }) {
  const crit = useQuery({ queryKey: ["church-criteria"], queryFn: () => api.adminChurchCriteria(), staleTime: Infinity });
  const prev = a.route_review?.church ?? null;
  const [marks, setMarks] = useState<Record<string, boolean>>(() => ({ ...(prev?.criteria ?? {}) }));
  const [reasoning, setReasoning] = useState("");
  const [counsel, setCounsel] = useState(prev?.counsel_ref ?? "");
  const [meets, setMeets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const list = crit.data?.criteria ?? [];
  const half = Math.ceil(list.length / 2);
  const missingCore = list.filter((c) => c.core && marks[c.key] !== true);
  const allMarked = list.length > 0 && list.every((c) => typeof marks[c.key] === "boolean");
  const save = async () => {
    setBusy(true); setErr("");
    try { await api.adminRouteReview(a.id, { kind: "church", criteria: marks, meets, reasoning: reasoning.trim(), counsel_ref: counsel.trim() }); setReasoning(""); await onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-t border-ed-ink pt-4">
        <p className={`m-0 ${caps} text-ed-muted`}>The church review · the IRS's characteristics of a church (Publication 1828)</p>
        <p className="m-0 text-[14px] text-ed-muted">No single one decides it. The four marked core must all be yes.</p>
      </div>
      {prev && (
        <p className="m-0 mt-4 border-l-2 border-ed-brand pl-4 text-[15px] text-[#3A352F]">
          Last review {day(prev.at)}: {prev.meets ? `meets the church route, until ${day(prev.expires_at)}` : "doesn't meet the church route"}. {prev.reasoning}
        </p>
      )}
      {crit.isLoading ? <p className="m-0 mt-4 text-ed-muted">Loading…</p> : (
        <div className="mt-2 grid gap-x-16 md:grid-cols-2">
          {[list.slice(0, half), list.slice(half)].map((col, i) => (
            <ul key={i} className="m-0 list-none p-0">
              {col.map((c) => (
                <li key={c.key} className="flex items-center justify-between gap-4 border-b border-ed-line py-3">
                  <span className="font-editorial text-[20px] leading-tight">
                    {c.label}{c.core && <span className="ml-2 align-middle text-[10px] font-medium uppercase tracking-[0.14em] text-ed-brand">Core</span>}
                  </span>
                  <span className="flex shrink-0" role="radiogroup" aria-label={c.label}>
                    {([true, false] as const).map((v) => (
                      <button key={String(v)} type="button" role="radio" aria-checked={marks[c.key] === v} onClick={() => setMarks((m) => ({ ...m, [c.key]: v }))}
                        className={`-ml-px border border-ed-ink px-3.5 py-1.5 text-[13px] font-medium first:ml-0 ${marks[c.key] === v ? "bg-ed-ink text-[#FBFAF7]" : "text-ed-ink hover:bg-ed-surface2"}`}>
                        {v ? "Yes" : "No"}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}
      <div className="mt-9 grid gap-x-16 gap-y-6 md:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-[14px] text-ed-muted">Your conclusion (kept on file)</span>
          <textarea value={reasoning} onChange={(e) => setReasoning(e.target.value)} rows={6} className={field}
            placeholder="Which documents you checked in Sumsub and why they show a church: EIN letter, bylaws, statement of faith, service bulletins, officers…" />
        </label>
        <div>
          <label className="block">
            <span className="mb-2 block text-[14px] text-ed-muted">Counsel's sign-off for the church route</span>
            <input value={counsel} onChange={(e) => setCounsel(e.target.value)} placeholder="For example: Counsel memo, Dec 20, 2026" className={field} />
          </label>
          <label className="mt-5 flex items-center gap-3">
            <input type="checkbox" checked={meets} onChange={(e) => setMeets(e.target.checked)} disabled={missingCore.length > 0} className="h-[18px] w-[18px] accent-[#1D1B18]" />
            <span className={missingCore.length ? "text-ed-muted" : "text-ed-ink"}>It meets the church route</span>
          </label>
          {missingCore.length > 0 && allMarked && <p className="m-0 mt-2 text-[13px] text-[#8A5A14]">It can't meet the route without: {missingCore.map((c) => c.label.toLowerCase()).join("; ")}.</p>}
          <button type="button" onClick={save} disabled={busy || !allMarked || reasoning.trim().length < 50 || !counsel.trim()} className={`mt-6 ${btn}`}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}Record the review →
          </button>
          {!allMarked && <p className="m-0 mt-2 text-[13px] text-ed-muted">Mark every characteristic yes or no.</p>}
          {err && <p className="m-0 mt-2 text-[14px] text-destructive">{err}</p>}
        </div>
      </div>
    </div>
  );
}

export default function RouteReview({ a, onDone }: { a: AdminApplication; onDone: () => Promise<void> }) {
  const route = a.route ?? "irs_listed";
  if (route === "irs_listed") return null;
  return (
    <section className="mt-2">
      {route === "church" && <ChurchReview a={a} onDone={onDone} />}
      {route === "group_exemption" && a.group_exemption && (
        <div className="border-t border-ed-ink pt-4">
          <p className={`m-0 ${caps} text-ed-muted`}>Route review · group exemption</p>
          <Confirm a={a} kind="group_inclusion" onDone={onDone} done={a.route_review?.group_inclusion}
            title={`Is ${a.organization_name} in ${a.group_exemption.central_name}'s group exemption (GEN ${a.group_exemption.gen})?`}
            hint="Check the denomination's letter or directory page listing this congregation." />
        </div>
      )}
      {route === "fiscal_sponsor" && a.fiscal_sponsor && (
        <div className="border-t border-ed-ink pt-4">
          <p className={`m-0 ${caps} text-ed-muted`}>Route review · fiscal sponsor</p>
          <Confirm a={a} kind="sponsor_agreement" onDone={onDone} done={a.route_review?.sponsor_agreement}
            title={`Has ${a.fiscal_sponsor.sponsor_name} signed a sponsorship agreement for ${a.organization_name}?`}
            hint="Check the signed agreement, and confirm it with the sponsor directly. The payout wallet must be the sponsor's." />
        </div>
      )}
    </section>
  );
}
