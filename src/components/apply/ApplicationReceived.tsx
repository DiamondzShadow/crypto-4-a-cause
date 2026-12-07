// "Application received" (owner-approved Figma "Sign-up — Option A · 2", 2026-12-07): the letter-slot photo beside
// the four things that stand between a charity and its first gift, each with where it stands.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type CharityCheck } from "@/lib/api";
import { Folio } from "@/components/site/editorial";
import SumsubKyb from "@/components/SumsubKyb";
import mailslot from "@/assets/photos/mailslot.webp";

type Row = { n: string; title: string; detail: string; state: "done" | "action" | "waiting"; action?: string };

const ApplicationReceived = ({ applicationId, orgName }: { applicationId: string; orgName: string }) => {
  const [kyb, setKyb] = useState(false);
  const q = useQuery({ queryKey: ["app-checks", applicationId], queryFn: () => api.applicationChecks(applicationId), refetchInterval: 15_000 });
  const find = (k: string) => q.data?.checks.find((c: CharityCheck) => c.key === k);
  const wallet = find("wallet"), business = find("kyb"), irs = find("irs"), registry = find("registry");
  const rows: Row[] = [
    { n: "I.", title: "Your wallet, proven", detail: wallet?.ok ? "You signed for it with the payout wallet." : wallet?.detail ?? "Sign with your payout wallet from your dashboard.", state: wallet?.ok ? "done" : "action", action: "Prove it →" },
    { n: "II.", title: "Business verification", detail: business?.ok ? "Verified by Sumsub, our verification partner." : "About ten minutes with Sumsub, our verification partner. Have your registration papers ready.", state: business?.ok ? "done" : "action", action: "Verify now →" },
    irs
      ? { n: "III.", title: "IRS listing", detail: irs.ok ? "Found on the IRS list of organizations eligible for tax-deductible gifts." : irs.detail ?? "Our reviewer checks the IRS list.", state: irs.ok ? "done" : "waiting" }
      : { n: "III.", title: "Charity register", detail: registry?.ok ? "Our reviewer confirmed your entry in your country’s charity register." : "Our reviewer checks your country’s charity register.", state: registry?.ok ? "done" : "waiting" },
    { n: "IV.", title: "Our review", detail: "A person on our team reads your application, usually within two business days.", state: "waiting" },
  ];
  const done = rows.filter((r) => r.state === "done").length;
  const needs = rows.filter((r) => r.state === "action").length;

  return (
    <section className="grid md:grid-cols-[minmax(0,42%)_minmax(0,1fr)]">
      <figure className="relative m-0 h-[360px] md:sticky md:top-0 md:h-screen">
        <img src={mailslot} alt="Envelopes pushed through the brass letter slot of a green front door" className="absolute inset-0 h-full w-full object-cover" />
        <figcaption className="absolute bottom-6 left-6 font-editorial text-[16px] italic text-white/90 md:left-10">Through the door, Tuesday morning.</figcaption>
      </figure>
      <div className="px-6 py-14 md:px-[10%] md:py-20">
        <Folio>{orgName} · Application</Folio>
        <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.95] tracking-[-0.02em] md:text-[88px]">Application<br />received.</h1>
        <p className="m-0 mt-6 max-w-[540px] text-[18px] leading-[1.6] text-[#3A352F]">
          Four checks stand between you and your first gift. {q.data ? `${["None", "One", "Two", "Three", "All four"][done]} ${done === 1 ? "is" : "are"} done.${needs ? ` ${needs === 1 ? "One needs" : `${needs} need`} you now.` : ""}` : ""}
        </p>
        <ol className="m-0 mt-10 list-none border-t border-ed-ink p-0">
          {rows.map((r) => (
            <li key={r.n} className="grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 border-b border-ed-line py-5">
              <span className="font-editorial text-[22px] italic text-ed-brand">{r.n}</span>
              <span>
                <span className="block font-editorial text-[28px] leading-tight">{r.title}</span>
                <span className="mt-1 block max-w-[440px] text-[15px] leading-[1.55] text-ed-muted">{r.detail}</span>
              </span>
              {r.state === "done" ? <span className="font-editorial text-[20px] italic text-ed-brand">Done</span>
                : r.state === "waiting" ? <span className="font-editorial text-[20px] italic text-ed-muted">Waiting</span>
                : r.n === "II." ? <button type="button" onClick={() => setKyb(true)} className="self-start text-[16px] font-medium text-ed-brand underline underline-offset-4">{r.action}</button>
                : <Link to="/dashboard#applications" className="self-start text-[16px] font-medium text-ed-brand underline underline-offset-4">{r.action}</Link>}
            </li>
          ))}
        </ol>
        {!business?.ok && (
          kyb ? <div className="mt-8"><SumsubKyb applicationId={applicationId} /></div> : (
            <button type="button" onClick={() => setKyb(true)} className="mt-8 flex w-full items-center justify-between bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F]">
              Verify your organization now <span className="font-editorial text-[26px] italic" aria-hidden="true">→</span>
            </button>
          )
        )}
        <p className="m-0 mt-5 text-[14px] text-ed-muted">We’ll email you when each check clears. Your <Link to="/dashboard">dashboard</Link> shows the same list.</p>
      </div>
    </section>
  );
};

export default ApplicationReceived;
