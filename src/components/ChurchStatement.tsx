// The church route's statement, signed by an officer on the charity dashboard (Figma "Approval routes · 2", node
// 110:7). Signing again renews it for 12 months. The server checks the version (server/src/charityRoutes.ts).
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { CHURCH_STATEMENT_VERSION, churchStatementItems } from "@/lib/routes";

type Signed = { name: string; title: string; at: string } | null | undefined;

export default function ChurchStatement({ applicationId, org, signed, ok }: { applicationId: string; org: string; signed: Signed; ok: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(!ok);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // The dashboard loads the application once; show what was just signed without waiting for a reload.
  const [justSigned, setJustSigned] = useState<Signed>(null);
  const shown = justSigned ?? signed;

  const sign = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.churchStatement(applicationId, { version: CHURCH_STATEMENT_VERSION, agree, name: name.trim(), title: title.trim() });
      setJustSigned({ name: name.trim(), title: title.trim(), at: new Date().toISOString() });
      setMsg({ ok: true, text: "Signed. It's good for 12 months; we'll remind you a month before it runs out." });
      setOpen(false);
      await Promise.all([qc.invalidateQueries({ queryKey: ["app-checks", applicationId] }), Promise.resolve()]);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-y border-ed-line py-6 text-[15px]">
      <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Verification · Church route</p>
      <p className="m-0 mt-2 font-editorial text-[34px] leading-[1.05] tracking-[-0.01em] text-ed-ink">{ok || justSigned ? "Church statement signed." : "Sign the church statement."}</p>
      <p className="m-0 mt-3 max-w-[620px] text-[16px] leading-[1.55] text-[#3A352F]">
        {(ok || justSigned) && shown
          ? `Signed by ${shown.name}, ${shown.title}, on ${new Date(shown.at).toLocaleDateString()}. It lasts 12 months; sign again any time to renew it.`
          : `An officer signs for ${org}. It lasts 12 months, and we remind you a month before it runs out. Version ${CHURCH_STATEMENT_VERSION}.`}
      </p>
      {(ok || justSigned) && !open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 text-[15px] font-medium text-ed-brand underline underline-offset-4">Sign again to renew →</button>
      )}
      {open && (
        <div className="mt-6">
          <p className="m-0 border-t border-ed-ink pt-4 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">The statement</p>
          <ol className="m-0 mt-2 list-none p-0">
            {churchStatementItems(org).map((s, i) => (
              <li key={i} className="grid grid-cols-[34px_minmax(0,1fr)] gap-4 border-b border-ed-line py-3">
                <span className="font-editorial text-[20px] text-ed-brand">{String(i + 1).padStart(2, "0")}</span>
                <span className="leading-[1.5] text-[#3A352F]">{s}</span>
              </li>
            ))}
          </ol>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-[14px] text-ed-muted">Officer's full name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="w-full border border-ed-line bg-[#FBFAF7] px-3.5 py-3 text-ed-ink outline-none focus:border-ed-ink" />
            </label>
            <label className="block">
              <span className="mb-2 block text-[14px] text-ed-muted">Title</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="organization-title" className="w-full border border-ed-line bg-[#FBFAF7] px-3.5 py-3 text-ed-ink outline-none focus:border-ed-ink" />
            </label>
          </div>
          <label className="mt-5 flex items-start gap-3">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-[18px] w-[18px] accent-[#1D1B18]" />
            <span className="text-ed-ink">I'm an officer of {org}, and I sign this statement for it.</span>
          </label>
          <button type="button" onClick={sign} disabled={busy || !agree || name.trim().length < 2 || title.trim().length < 2}
            className="mt-6 inline-flex items-center gap-2 bg-ed-brand px-6 py-4 font-medium text-white hover:bg-[#24402F] disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Sign the statement →
          </button>
          <p className="m-0 mt-4 max-w-[620px] text-[14px] leading-[1.45] text-ed-muted">Signing records the name, title, time and your sign-in.</p>
        </div>
      )}
      {msg && <p className={`m-0 mt-4 text-sm ${msg.ok ? "text-ed-brand" : "text-destructive"}`}>{msg.text}</p>}
    </div>
  );
}
