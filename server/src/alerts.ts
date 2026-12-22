// Alerts for charities: shown on their dashboard and, when email is configured, sent to the charity's contact email.
//
// Env (optional): C4C_RESEND_API_KEY and C4C_NOTIFY_FROM ("Crypto 4 A Cause <alerts@crypto4ac.com>", a sender on a
// domain verified in Resend). Without them alerts still appear on the dashboard.
import type { Db } from "mongodb";
import { randomUUID } from "node:crypto";

export type AlertKind =
  | "donation_received" | "vault_claimable" | "vault_claim_sent" | "vault_claim_reminder" | "vault_member_joined"
  | "usdc_claim_reminder" | "usdc_reclaim_warning" | "usdc_claimed"
  | "application_approved" | "application_rejected" | "wallet_change_approved" | "wallet_change_refused"
  | "church_renewal_due" | "church_renewal_lapsed";

export type Alert = {
  _id: string; user_id: string; application_id: string; kind: AlertKind; title: string; body: string; link: string | null;
  created_at: Date; read_at: Date | null; emailed_at: Date | null; dedupe: string | null;
};

const SITE = (process.env.C4C_SITE_URL ?? "https://crypto4ac.com").replace(/\/+$/, "");
export const emailEnabled = () => !!process.env.C4C_RESEND_API_KEY && !!process.env.C4C_NOTIFY_FROM;

/** Sends one email through Resend. Throws on failure so the caller can retry later. */
async function sendEmail(to: string, subject: string, text: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.C4C_RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.C4C_NOTIFY_FROM, to: [to], subject, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
}

/**
 * Creates an alert for the owner of a charity application. `dedupe` makes it idempotent: the same key never
 * creates a second alert (e.g. one alert per donation).
 */
export async function alertCharity(db: Db, prefix: string, applicationId: string, a: { kind: AlertKind; title: string; body: string; link?: string | null; dedupe?: string | null }) {
  const app: any = await db.collection(prefix + "charity_applications").findOne({ _id: applicationId } as any, { projection: { user_id: 1 } });
  if (!app?.user_id) return null;
  const doc: Alert = {
    _id: randomUUID(), user_id: app.user_id, application_id: applicationId, kind: a.kind, title: a.title, body: a.body,
    link: a.link ?? null, created_at: new Date(), read_at: null, emailed_at: null, dedupe: a.dedupe ?? null,
  };
  try {
    await db.collection(prefix + "alerts").insertOne(doc as any);
  } catch (e: any) {
    if (e?.code === 11000) return null; // already alerted
    throw e;
  }
  return doc;
}

/** Emails alerts not yet emailed (oldest first), to charities that haven't turned email off. */
export async function sendPendingAlertEmails(db: Db, prefix = "", send = sendEmail) {
  if (!emailEnabled() && send === sendEmail) return 0;
  const alerts = db.collection(prefix + "alerts");
  const apps = db.collection(prefix + "charity_applications");
  const due = await alerts.find({ emailed_at: null, created_at: { $gt: new Date(Date.now() - 3 * 24 * 3_600_000) } } as any).sort({ created_at: 1 }).limit(50).toArray();
  let n = 0;
  for (const a of due as any[]) {
    const app: any = await apps.findOne({ _id: a.application_id } as any, { projection: { contact_email: 1, organization_name: 1, alert_email: 1 } });
    if (!app?.contact_email || app.alert_email === false) {
      await alerts.updateOne({ _id: a._id } as any, { $set: { emailed_at: new Date(0) } }); // nothing to send
      continue;
    }
    const link = a.link ? `\n\n${SITE}${a.link}` : `\n\n${SITE}/dashboard`;
    try {
      await send(app.contact_email, a.title, `${a.body}${link}\n\nYou're receiving this because ${app.organization_name} is listed on Crypto 4 A Cause. Turn these emails off on your dashboard.`);
      await alerts.updateOne({ _id: a._id } as any, { $set: { emailed_at: new Date() } });
      n++;
    } catch (e: any) {
      console.error(`alert email ${a._id}:`, e?.message ?? e);
    }
  }
  return n;
}

/** Turns confirmed donations into "donation received" alerts, once each, starting from when alerts were switched on. */
export async function alertNewDonations(db: Db, prefix = "") {
  const settings = db.collection(prefix + "settings");
  let s: any = await settings.findOne({ _id: "alerts" } as any);
  if (!s) {
    await settings.updateOne({ _id: "alerts" } as any, { $setOnInsert: { since: new Date() } }, { upsert: true });
    s = await settings.findOne({ _id: "alerts" } as any);
  }
  const donations = db.collection(prefix + "donations");
  const rows = await donations.find({ status: "confirmed", alerted_at: { $exists: false }, confirmed_at: { $gte: s.since } } as any).limit(100).toArray();
  for (const d of rows as any[]) {
    const amount = d.symbol === "BTC" || d.symbol === "cbBTC" ? `${Number(d.amount).toFixed(8).replace(/\.?0+$/, "")} ${d.symbol}` : d.symbol === "USDC" ? `$${Number(d.amount).toFixed(2)} USDC` : `${Number(d.amount).toLocaleString("en-US")} ${d.symbol}`;
    const where = d.source === "btc_vault"
      ? " It's in your Bitcoin vault: claim it from your dashboard whenever you like."
      : d.claim_gift_id
        ? " It's waiting for you on Crypto 4 A Cause: claim it from your dashboard to receive it. Claiming is free: you only sign, and we pay the network fee."
        : "";
    await alertCharity(db, prefix, d.charity_application_id, {
      kind: "donation_received", title: d.claim_gift_id ? `New donation to claim: ${amount}` : `New donation: ${amount}`,
      body: `${amount} was donated to your organization on Crypto 4 A Cause.${where}`, link: "/dashboard", dedupe: `donation:${d._id}`,
    });
    await donations.updateOne({ _id: d._id } as any, { $set: { alerted_at: new Date() } });
  }
  return rows.length;
}
