// What a charity must pass before it can be approved, in one place, so the dashboard (what's left to do), the admin
// review (what to look at) and the approval gate (what's enforced) always agree.
//
// Hard checks (no override): the payout wallet is proven by signature; Sumsub business verification (KYB) passed.
// Review checks (a reviewer may approve anyway, only with a written reason that is stored with the approval):
//   - US: the EIN is on the IRS list of organizations eligible for tax-deductible gifts (Publication 78);
//   - outside the US: the reviewer confirms the national charity register entry (the reason holds its link);
//   - the company name Sumsub verified matches the name on the application (and the IRS name, for the US).
// Advisory (shown, never blocking): the contact email is on the organization's own domain, not free webmail, so the
// login (and a wallet made in the portal with it) belongs to the organization rather than one person.
import { isUS, lookupEin, normalizeEin, type IrsRecord } from "./irs";
import { routeOf, type RouteCheck } from "./charityRoutes";

const STOP = new Set(["inc", "incorporated", "llc", "ltd", "limited", "corp", "corporation", "co", "company", "the", "of", "and", "a", "an", "pbc", "nfp", "npo"]);
const tokens = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t));

/** 0..1: how alike two organization names are (shared words over all words, ignoring Inc/LLC/The…). */
export function nameScore(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  const x = new Set(tokens(a)), y = new Set(tokens(b));
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter((t) => y.has(t)).length;
  const sx = [...x].join(" "), sy = [...y].join(" ");
  if (sx === sy) return 1;
  return shared / new Set([...x, ...y]).size;
}
export const NAME_MATCH = 0.6;

const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "aol.com",
  "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com", "yandex.com", "zoho.com", "hey.com",
]);
const host = (url: string | null | undefined) => {
  try { return new URL(/^https?:\/\//.test(url ?? "") ? url! : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
};
export function emailCheck(email: string, website: string | null | undefined) {
  const domain = (email.split("@")[1] ?? "").toLowerCase();
  const site = host(website);
  return { domain, free_mail: FREE_MAIL.has(domain), matches_website: !!site && (domain === site || domain.endsWith(`.${site}`) || site.endsWith(`.${domain}`)) };
}

export type TaxCheck =
  | { status: "irs_listed"; ein: string; irs: IrsRecord; name_score: number; checked_at: Date }
  | { status: "irs_not_listed"; ein: string; checked_at: Date }
  | { status: "missing_ein"; checked_at: Date }
  | { status: "irs_unavailable"; ein: string; checked_at: Date }
  | { status: "non_us"; checked_at: Date };

/** The IRS check for an application, computed now. `lookup` returns undefined when the IRS file isn't loaded. */
export function taxCheck(app: { country: string; tax_id?: string | null; organization_name: string }, lookup: (ein: string) => IrsRecord | null | undefined = lookupEin): TaxCheck {
  const checked_at = new Date();
  if (!isUS(app.country)) return { status: "non_us", checked_at };
  const ein = normalizeEin(app.tax_id);
  if (!ein) return { status: "missing_ein", checked_at };
  const rec = lookup(ein);
  if (rec === undefined) return { status: "irs_unavailable", ein, checked_at };
  if (!rec) return { status: "irs_not_listed", ein, checked_at };
  return { status: "irs_listed", ein, irs: rec, name_score: nameScore(app.organization_name, rec.name), checked_at };
}

export interface Verification { wallet_verified?: boolean; kyb_status?: string; kyb_company_name?: string | null; kyb_country?: string | null; kyb_registration_number?: string | null }

export interface Check { key: string; ok: boolean; kind: "required" | "review" | "advice"; label: string; detail?: string }

/** Every check for an application, in the order a charity works through them. `route` holds the checks a route
 * other than irs_listed uses in place of the applicant's own IRS listing (charityRoutes.routeChecks). */
export function charityChecks(app: any, v: Verification | null, tax: TaxCheck, route: RouteCheck[] = []): Check[] {
  const out: Check[] = [];
  out.push({ key: "wallet", kind: "required", ok: !!v?.wallet_verified, label: "Payout wallet proven by signature", detail: v?.wallet_verified ? undefined : "Sign with your payout wallet from your dashboard." });
  const kyb = v?.kyb_status ?? "none";
  out.push({ key: "kyb", kind: "required", ok: kyb === "verified", label: "Business verification (Sumsub)", detail: kyb === "verified" ? undefined : kyb === "rejected" ? "Sumsub rejected the verification. Contact us." : kyb === "pending" ? "Submitted; waiting for Sumsub's review." : "Not started." });
  if (tax.status === "non_us") {
    out.push({ key: "registry", kind: "review", ok: !!app.registry_confirmation, label: "Charity register entry confirmed by our reviewer", detail: app.registry_confirmation ? String(app.registry_confirmation.note ?? "") : "Our reviewer checks your country's charity register." });
  } else if (routeOf(app) !== "irs_listed") {
    out.push(...route);
  } else {
    const ok = tax.status === "irs_listed";
    const detail = tax.status === "irs_listed" ? `IRS lists EIN ${tax.ein} as ${tax.irs.name}, ${tax.irs.city} ${tax.irs.state} (${tax.irs.codes || "eligible"}).`
      : tax.status === "irs_not_listed" ? `EIN ${tax.ein} isn't on the IRS list of organizations eligible for tax-deductible gifts (Publication 78).`
      : tax.status === "missing_ein" ? "Enter your EIN (9 digits) on your application."
      : "The IRS list couldn't be read just now; it's checked again automatically.";
    out.push({ key: "irs", kind: "review", ok, label: "Listed by the IRS as eligible for tax-deductible gifts", detail });
  }
  const names = [v?.kyb_company_name, tax.status === "irs_listed" ? tax.irs.name : null].filter(Boolean) as string[];
  if (kyb === "verified") {
    const score = names.length ? Math.min(...names.map((n) => nameScore(app.organization_name, n))) : 0;
    out.push({
      key: "name", kind: "review", ok: names.length > 0 && score >= NAME_MATCH, label: "Verified name matches the application",
      detail: names.length ? `Application: ${app.organization_name}. Verified: ${names.join("; ")}.` : "Sumsub didn't report a company name; the reviewer compares the documents.",
    });
  }
  const e = emailCheck(app.contact_email ?? "", app.website);
  out.push({
    key: "email", kind: "advice", ok: !e.free_mail, label: "Contact email on the organization's own domain",
    detail: e.free_mail ? `${e.domain} is a personal email service. Use an address your organization controls, so the account and any wallet made with it stay with the organization.` : e.matches_website ? undefined : `${e.domain} doesn't match the website; the reviewer checks it belongs to the organization.`,
  });
  return out;
}

/** What still stands between an application and approval. */
export function blockers(checks: Check[]) {
  return { required: checks.filter((c) => c.kind === "required" && !c.ok), review: checks.filter((c) => c.kind === "review" && !c.ok) };
}
