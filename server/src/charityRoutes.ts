// The four ways a US charity can be approved:
//   irs_listed       its own EIN is on IRS Publication 78 (the default, checked automatically)
//   group_exemption  a congregation covered by its denomination's IRS group exemption: the central organization's EIN
//                    must be on Pub 78, and a reviewer confirms the congregation is on the denomination's list
//   church           a church, integrated auxiliary or convention that is tax-exempt by law without applying (IRC
//                    §508(c)(1)(A)) and so isn't on Pub 78: an officer signs the church statement and a reviewer
//                    completes the church checklist; it lasts 12 months, then the charity renews
//   fiscal_sponsor   a project run under an IRS-listed sponsor: the sponsor's EIN must be on Pub 78, and a reviewer
//                    confirms the signed sponsorship agreement
// The church route is off unless the server enables it (C4C_CHURCH_ROUTE=1), because the privacy policy and terms
// must be updated, and counsel must sign off, before any church is approved without an IRS listing.
import type { Db } from "mongodb";
import { alertCharity } from "./alerts";
import { normalizeEin, type IrsRecord } from "./irs";

export const ROUTES = ["irs_listed", "group_exemption", "church", "fiscal_sponsor"] as const;
export type Route = (typeof ROUTES)[number];
export const CHURCH_KINDS = ["church", "integrated_auxiliary", "convention"] as const;

/** The statement an officer signs for the church route (its text: churchStatementItems in src/lib/routes.ts). */
export const CHURCH_STATEMENT_VERSION = "2026-12-20";
const YEAR = 365 * 24 * 3_600_000;
const DAY = 24 * 3_600_000;

/**
 * The IRS's own characteristics of a church (Publication 1828). No single one decides it; the reviewer marks each,
 * and the four marked core must all hold for the church route.
 */
export const CHURCH_CRITERIA = [
  { key: "legal_existence", label: "Distinct legal existence", core: true },
  { key: "creed_worship", label: "Recognized creed and form of worship", core: true },
  { key: "ecclesiastical_government", label: "Definite and distinct ecclesiastical government", core: false },
  { key: "doctrine", label: "Formal code of doctrine and discipline", core: false },
  { key: "religious_history", label: "Distinct religious history", core: false },
  { key: "membership", label: "Membership not associated with another church or denomination", core: false },
  { key: "ministers_organization", label: "Organization of ordained ministers", core: false },
  { key: "ministers_selected", label: "Ordained ministers selected after completing prescribed studies", core: false },
  { key: "literature", label: "Literature of its own", core: false },
  { key: "places_of_worship", label: "Established places of worship", core: false },
  { key: "congregation", label: "Regular congregations", core: true },
  { key: "services", label: "Regular religious services", core: true },
  { key: "sunday_school", label: "Religious instruction of the young", core: false },
  { key: "minister_schools", label: "Schools for preparing its ministers", core: false },
] as const;

const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const routeOf = (a: any): Route => ((ROUTES as readonly string[]).includes(a?.route) ? a.route : "irs_listed");

/** Read and check the route the applicant chose, and that route's own fields. */
export function routeFields(b: any, opts: { churchRoute: boolean }): { error: string } | { route: Route; fields: Record<string, unknown> } {
  const route = (b.route ?? "irs_listed") as Route;
  if (!(ROUTES as readonly string[]).includes(route)) return { error: "Unknown route" };
  if (route === "irs_listed") return { route, fields: { route, group_exemption: null, church: null, fiscal_sponsor: null } };
  if (route === "group_exemption") {
    const g = b.group_exemption ?? {};
    const gen = s(g.gen, 10).replace(/\D/g, "");
    const central_ein = normalizeEin(s(g.central_ein, 20));
    const central_name = s(g.central_name, 200);
    if (!/^\d{4}$/.test(gen)) return { error: "Group exemption: enter the 4-digit group exemption number (GEN) from your denomination's IRS letter." };
    if (!central_ein) return { error: "Group exemption: enter your denomination's EIN (9 digits)." };
    if (!central_name) return { error: "Group exemption: enter your denomination's name." };
    return { route, fields: { route, group_exemption: { gen, central_ein, central_name }, church: null, fiscal_sponsor: null } };
  }
  if (route === "fiscal_sponsor") {
    const f = b.fiscal_sponsor ?? {};
    const sponsor_ein = normalizeEin(s(f.sponsor_ein, 20));
    const sponsor_name = s(f.sponsor_name, 200);
    if (!sponsor_name) return { error: "Fiscal sponsor: enter your sponsor's name." };
    if (!sponsor_ein) return { error: "Fiscal sponsor: enter your sponsor's EIN (9 digits)." };
    return { route, fields: { route, fiscal_sponsor: { sponsor_ein, sponsor_name }, group_exemption: null, church: null } };
  }
  // church
  if (!opts.churchRoute) return { error: "The church route isn't open yet. Choose another route, or ask us to be told when it opens." };
  const ch = b.church ?? {};
  const kind = s(ch.kind, 40);
  if (!(CHURCH_KINDS as readonly string[]).includes(kind)) return { error: "Church route: say whether you are a church, an integrated auxiliary of a church, or a convention of churches." };
  const worship_address = s(ch.worship_address, 300);
  const service_schedule = s(ch.service_schedule, 500);
  const affiliated_church = s(ch.affiliated_church, 200);
  if (kind !== "integrated_auxiliary" && (!worship_address || !service_schedule)) return { error: "Church route: give the address where services are held and when they are held." };
  if (kind === "integrated_auxiliary" && !affiliated_church) return { error: "Church route: name the church you are an integrated auxiliary of." };
  return { route, fields: { route, church: { kind, worship_address: worship_address || null, service_schedule: service_schedule || null, affiliated_church: affiliated_church || null }, group_exemption: null, fiscal_sponsor: null } };
}

/** Whether the church route's statement and review are both in force at `now`. */
export function churchStatus(a: any, now = Date.now()) {
  const st = a?.church?.statement;
  const rv = a?.route_review?.church;
  const statementOk = !!st && st.version === CHURCH_STATEMENT_VERSION && new Date(st.at).getTime() + YEAR > now;
  const reviewOk = !!rv && rv.meets === true && new Date(rv.expires_at).getTime() > now;
  const expiresAt = st && rv ? new Date(Math.min(new Date(st.at).getTime() + YEAR, new Date(rv.expires_at).getTime())) : null;
  return { statementOk, reviewOk, expiresAt };
}

export interface RouteCheck { key: string; ok: boolean; kind: "required" | "review" | "advice"; label: string; detail?: string }

/**
 * The checks a route adds in place of the applicant's own IRS listing. `lookup` returns undefined while the IRS file
 * isn't loaded. Church checks are "required": they can't be approved past with a written reason.
 */
export function routeChecks(a: any, lookup: (ein: string) => IrsRecord | null | undefined): RouteCheck[] {
  const route = routeOf(a);
  const listed = (ein: string, who: string, key: string): RouteCheck => {
    const rec = lookup(ein);
    return rec ? { key, kind: "review", ok: true, label: `${who} listed by the IRS`, detail: `IRS lists EIN ${ein} as ${rec.name}, ${rec.city} ${rec.state}.` }
      : { key, kind: "review", ok: false, label: `${who} listed by the IRS`, detail: rec === undefined ? "The IRS list couldn't be read just now; it's checked again automatically." : `EIN ${ein} isn't on the IRS list of organizations eligible for tax-deductible gifts (Publication 78).` };
  };
  if (route === "group_exemption") {
    const g = a.group_exemption;
    const inc = a.route_review?.group_inclusion;
    return [
      listed(g.central_ein, `${g.central_name}`, "central_irs"),
      { key: "group_inclusion", kind: "review", ok: inc?.confirmed === true, label: `Included in ${g.central_name}'s group exemption (GEN ${g.gen})`,
        detail: inc?.confirmed ? s(inc.note, 300) || undefined : "Send the denomination's letter or directory page that lists your congregation. Our reviewer confirms it." },
    ];
  }
  if (route === "fiscal_sponsor") {
    const f = a.fiscal_sponsor;
    const ag = a.route_review?.sponsor_agreement;
    return [
      listed(f.sponsor_ein, `Sponsor ${f.sponsor_name}`, "sponsor_irs"),
      { key: "sponsor_agreement", kind: "review", ok: ag?.confirmed === true, label: `Signed sponsorship agreement with ${f.sponsor_name}`,
        detail: ag?.confirmed ? s(ag.note, 300) || undefined : "Send the signed fiscal sponsorship agreement. Our reviewer confirms it with the sponsor." },
    ];
  }
  if (route === "church") {
    const st = churchStatus(a);
    return [
      { key: "church_statement", kind: "required", ok: st.statementOk, label: "Church statement signed by an officer",
        detail: st.statementOk ? `Signed by ${a.church.statement.name}, ${a.church.statement.title}.` : "An officer signs the church statement from your dashboard. It's renewed every 12 months." },
      { key: "church_review", kind: "required", ok: st.reviewOk, label: "Church review completed by our reviewer",
        detail: st.reviewOk ? `Reviewed ${new Date(a.route_review.church.at).toDateString()}; valid until ${new Date(a.route_review.church.expires_at).toDateString()}.` : "Our reviewer checks your documents in Sumsub against the IRS's characteristics of a church." },
    ];
  }
  return [];
}

/**
 * What donors see about how a charity was verified (no personal data). `irsListed` says whether the charity's own EIN
 * is on Publication 78 right now: only then does it say "IRS-listed". A US charity approved without that (an older
 * listing, or one a reviewer approved by hand) says it was reviewed instead.
 */
export function publicRoute(a: any, irsListed?: boolean) {
  const route = routeOf(a);
  if (route === "group_exemption") return { route, label: `Covered by the IRS group exemption of ${a.group_exemption.central_name}` };
  if (route === "fiscal_sponsor") return { route, label: `Fiscally sponsored by ${a.fiscal_sponsor.sponsor_name}` };
  if (route === "church") return { route, label: "Church: tax-exempt by law, not on the IRS list", expires_at: a.route_expires_at ?? null };
  if (!(a.country && /^(us|usa|u\.s\.a?\.?|united states( of america)?|america)$/i.test(a.country.trim()))) return { route, label: "Verified charity", basis: "register" as const };
  return irsListed ? { route, label: "IRS-listed charity", basis: "irs" as const } : { route, label: "Verified charity, reviewed by our team", basis: "review" as const };
}

/** Reviewer input for a route, checked. Returns what to store under route_review.<kind>. */
export function routeReview(a: any, b: any, by: string, now = new Date()): { error: string } | { kind: string; value: Record<string, unknown> } {
  const route = routeOf(a);
  const note = s(b.note, 2000);
  if (b.kind === "group_inclusion") {
    if (route !== "group_exemption") return { error: "This application isn't on the group exemption route." };
    if (b.confirmed !== true || note.length < 20) return { error: "Confirm the inclusion and say what you checked (at least 20 characters)." };
    return { kind: "group_inclusion", value: { confirmed: true, note, by, at: now } };
  }
  if (b.kind === "sponsor_agreement") {
    if (route !== "fiscal_sponsor") return { error: "This application isn't on the fiscal sponsor route." };
    if (b.confirmed !== true || note.length < 20) return { error: "Confirm the agreement and say what you checked (at least 20 characters)." };
    return { kind: "sponsor_agreement", value: { confirmed: true, note, by, at: now } };
  }
  if (b.kind === "church") {
    if (route !== "church") return { error: "This application isn't on the church route." };
    const given = b.criteria ?? {};
    const criteria: Record<string, boolean> = {};
    for (const c of CHURCH_CRITERIA) {
      if (typeof given[c.key] !== "boolean") return { error: `Mark every characteristic yes or no (missing: ${c.label}).` };
      criteria[c.key] = given[c.key];
    }
    const missingCore = CHURCH_CRITERIA.filter((c) => c.core && !criteria[c.key]).map((c) => c.label);
    const reasoning = s(b.reasoning, 4000);
    const counsel_ref = s(b.counsel_ref, 300);
    if (reasoning.length < 50) return { error: "Explain the conclusion (at least 50 characters): which documents you checked and why they show a church." };
    if (!counsel_ref) return { error: "Give the reference for counsel's sign-off on the church route." };
    const meets = missingCore.length === 0 && b.meets === true;
    if (b.meets === true && missingCore.length) return { error: `It can't meet the church route without: ${missingCore.join("; ")}.` };
    return { kind: "church", value: { criteria, meets, reasoning, counsel_ref, by, at: now, expires_at: new Date(now.getTime() + YEAR) } };
  }
  return { error: "Unknown review kind" };
}

/** Reads the officer's signed church statement. */
export function churchStatement(b: any, ip: string, now = new Date()): { error: string } | { value: Record<string, unknown> } {
  if (b.version !== CHURCH_STATEMENT_VERSION) return { error: "Please sign the current church statement." };
  if (b.agree !== true) return { error: "Tick the box to sign the statement." };
  const name = s(b.name, 100);
  const title = s(b.title, 100);
  if (name.length < 2 || title.length < 2) return { error: "Give the officer's name and title." };
  return { value: { version: CHURCH_STATEMENT_VERSION, name, title, at: now, ip } };
}

/**
 * Church listings: warn 30 days before the statement or review runs out, and take the listing down when it does
 * (the charity can still sign in and renew). Runs hourly.
 */
export async function churchRenewals(db: Db, prefix = "", now = Date.now(), onLapse: (wallet: string) => Promise<unknown> = async () => null) {
  const apps = db.collection<any>(prefix + "charity_applications");
  const rows = await apps.find({ status: "approved", route: "church" }).limit(5000).toArray();
  let warned = 0, lapsed = 0;
  for (const a of rows) {
    const { expiresAt } = churchStatus(a, now);
    const at = expiresAt?.getTime() ?? 0;
    if (!expiresAt || at <= now) {
      await apps.updateOne({ _id: a._id, status: "approved" }, { $set: { status: "under_review", route_lapsed_at: new Date(now), updated_at: new Date(now) } });
      // Bitcoin payouts on Base follow approvals; a paused church comes off that list too.
      await onLapse(a.wallet_address).catch((e: any) => console.error(`church lapse ${a._id}:`, e?.message ?? e));
      await alertCharity(db, prefix, a._id, {
        kind: "church_renewal_lapsed", title: `${a.organization_name} is paused until you renew`,
        body: "Your church listing ran past its 12 months, so donations are paused. Sign the church statement again from your dashboard; our reviewer then renews the review.",
        link: "/dashboard", dedupe: `church_lapsed:${a._id}:${at}`,
      });
      lapsed++;
    } else if (at - now <= 30 * DAY) {
      const w = await alertCharity(db, prefix, a._id, {
        kind: "church_renewal_due", title: `Renew ${a.organization_name}'s church listing by ${expiresAt.toDateString()}`,
        body: `Your church listing lasts 12 months. To keep receiving donations after ${expiresAt.toDateString()}, sign the church statement again from your dashboard.`,
        link: "/dashboard", dedupe: `church_due:${a._id}:${at}`,
      });
      if (w) warned++;
    }
    if (expiresAt && a.route_expires_at?.getTime?.() !== expiresAt.getTime()) await apps.updateOne({ _id: a._id }, { $set: { route_expires_at: expiresAt } });
  }
  return { warned, lapsed };
}
