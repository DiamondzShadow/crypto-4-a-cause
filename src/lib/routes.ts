// The four ways a US charity is approved (server/src/charityRoutes.ts; Figma "Approval routes · 1").
import type { ChurchKind, Route } from "@/lib/api";

export const ROUTE_OPTIONS: { value: Route; title: string; sub: string; text: string }[] = [
  { value: "irs_listed", title: "IRS-listed charity", sub: "Most US charities",
    text: "Your EIN is on the IRS list of charities eligible for tax-deductible gifts (Publication 78). We check it automatically." },
  { value: "group_exemption", title: "Congregation under a denomination", sub: "Group exemption",
    text: "Your denomination's IRS group exemption covers you. Give its 4-digit group exemption number and its EIN; a reviewer confirms you're on its list." },
  { value: "church", title: "Church, not on the IRS list", sub: "Tax-exempt by law",
    text: "Churches are tax-exempt by law without applying. An officer signs our church statement and a reviewer checks your documents. Renewed every 12 months." },
  { value: "fiscal_sponsor", title: "Project with a fiscal sponsor", sub: "No EIN of your own",
    text: "An IRS-listed charity receives the gifts for you under a signed agreement. Give its name and EIN." },
];

export const CHURCH_KIND_OPTIONS: { value: ChurchKind; label: string }[] = [
  { value: "church", label: "A church" },
  { value: "integrated_auxiliary", label: "An integrated auxiliary of a church" },
  { value: "convention", label: "A convention or association of churches" },
];

/** The church statement version the server expects (CHURCH_STATEMENT_VERSION in server/src/charityRoutes.ts). */
export const CHURCH_STATEMENT_VERSION = "2026-12-20";
export const churchStatementItems = (org: string) => [
  `${org} is a church (IRC §508(c)(1)(A)) and hasn't applied for, or hasn't received, IRS recognition.`,
  "It is run only for religious or other charitable purposes, no one profits from it, and its assets go to another exempt organization if it closes.",
  "It takes no part in any campaign for or against a candidate, and lobbying isn't a substantial part of what it does.",
  "It isn't on the IRS Auto-Revocation List, and the IRS hasn't told it that it isn't tax-exempt.",
  "The documents it gave Sumsub are true and complete.",
  "It will tell Crypto 4 A Cause within 30 days if any of this stops being true.",
  "It will sign IRS Form 8283 for donors who need it, and acknowledge every gift of $250 or more in writing.",
];

/** What donors are shown under "What we checked", by route. */
export const WHAT_WE_CHECKED: Record<Route, string[]> = {
  irs_listed: ["Its EIN on the IRS list of charities eligible for tax-deductible gifts (Publication 78)", "Its incorporation and the people acting for it, through Sumsub", "That it controls the wallet gifts go to"],
  group_exemption: ["Its denomination on the IRS list (Publication 78)", "The denomination's letter or directory listing this congregation", "Its incorporation and the people acting for it, through Sumsub", "That it controls the wallet gifts go to"],
  church: ["The IRS letter giving its EIN, in its own name", "Bylaws: a religious purpose, no private benefit, assets to another exempt group if it closes", "A statement of faith, and proof of regular services and a congregation", "Two officers' identity, through Sumsub", "An officer's signed church statement", "Our reviewer's check against the IRS's characteristics of a church"],
  fiscal_sponsor: ["Its sponsor on the IRS list (Publication 78)", "The signed sponsorship agreement, confirmed with the sponsor", "The wallet gifts go to, proven by its own signature"],
};
