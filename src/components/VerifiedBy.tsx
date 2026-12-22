// How a charity was verified, under its name wherever donors choose one (Figma "Approval routes · 4", node 112:7):
// one line from the server (publicRoute in server/src/charityRoutes.ts), and "What we checked" opens the details.
import { useState } from "react";
import type { PublicCharity } from "@/lib/api";
import { WHAT_WE_CHECKED } from "@/lib/routes";

const NON_US = ["Its entry on its country's charity register, checked by our reviewer", "Its incorporation and the people acting for it, through Sumsub", "That it controls the wallet gifts go to"];
const REVIEWED = ["Its incorporation and the people acting for it, through Sumsub", "That it controls the wallet gifts go to", "Our reviewer's check of its registration. It isn't on the IRS list of charities eligible for tax-deductible gifts"];

export default function VerifiedBy({ charity, open: startOpen = false }: { charity: Pick<PublicCharity, "id" | "verified_by">; open?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const v = charity.verified_by;
  if (!v) return null;
  const items = v.route === "irs_listed" && v.basis === "register" ? NON_US : v.route === "irs_listed" && v.basis === "review" ? REVIEWED : WHAT_WE_CHECKED[v.route] ?? [];
  const panel = `checked-${charity.id}`;
  return (
    <div className="mt-3">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-editorial text-[18px] text-ed-brand" aria-hidden="true">✓</span>
        <span className="font-editorial text-[18px] italic text-ed-brand">{v.label}</span>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panel} className="text-[14px] text-ed-ink hover:underline">
          What we checked {open ? "↑" : "↓"}
        </button>
      </p>
      {open && (
        <div id={panel} className="mt-4 grid gap-8 bg-ed-surface2 p-6 md:grid-cols-2 md:gap-14 md:p-8">
          <div>
            <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">What we checked</p>
            <ul className="m-0 mt-3 list-none space-y-2.5 p-0">
              {items.map((s) => (
                <li key={s} className="grid grid-cols-[18px_minmax(0,1fr)] gap-2 text-[15px] leading-[1.5] text-ed-ink"><span className="text-ed-brand" aria-hidden="true">—</span>{s}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Good to know</p>
            {v.route === "church" && (
              <p className="m-0 mt-3 text-[15px] leading-[1.5] text-[#3A352F]">
                Churches are tax-exempt by law without applying to the IRS, so many real churches aren't on its list. This listing is checked again every 12 months
                {v.expires_at ? `; next by ${new Date(v.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : ""}.
              </p>
            )}
            <p className="m-0 mt-3 text-[15px] leading-[1.5] text-[#3A352F]">
              {v.route === "church"
                ? "In its signed statement, the church agreed to acknowledge every gift of $250 or more in writing, and to sign IRS Form 8283 when a donor needs it. "
                : "For a deduction, keep the charity's written receipt for any gift of $250 or more. "}
              Crypto gifts over $5,000 need an appraisal and IRS Form 8283 signed by the charity. Ask your tax adviser about your deduction.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
