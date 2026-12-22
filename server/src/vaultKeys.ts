// Bitcoin vault keys kept easy, without Crypto 4 A Cause ever being able to open them.
//
// Locked keys: the charity's browser makes the vault's 12 words, then locks them with a key only one of its passkeys
// can produce (WebAuthn PRF). This server stores the locked copy (salt, iv, ciphertext). It cannot open it, and it
// already holds the platform key, so holding an openable copy would let it move a charity's Bitcoin.
//
// Backup people: the key holder's browser locks the words with a fresh one-time key and uploads only that ciphertext
// as an invite. The one-time key travels in the invite link's #fragment, which browsers never send to a server, so we
// can't read the invite either. The invitee signs in (any account), unlocks the words in their browser, locks them to
// their own passkey and accepts. They can claim only after the key holder confirms them, so a leaked link alone
// isn't enough.
import { randomBytes } from "node:crypto";
import type { Context, Hono, Next } from "hono";
import type { Db } from "mongodb";
import { alertCharity } from "./alerts";

export const MAX_KEYS = 20;
export const MAX_OPEN_INVITES = 5;
export const INVITE_DAYS = 7;

const B64URL = /^[A-Za-z0-9_-]+$/;
const b64len = (v: unknown, min: number, max: number) => typeof v === "string" && B64URL.test(v) && v.length >= min && v.length <= max;
/** A locked key as the browser sends it. Sizes: 32-byte salt, 12-byte iv, ciphertext of 12 words plus the GCM tag. */
export function lockedKeyOf(b: any): { id: string; label: string; salt: string; iv: string; ct: string } | null {
  if (!b || !b64len(b.id, 16, 1400) || !b64len(b.salt, 43, 43) || !b64len(b.iv, 16, 16) || !b64len(b.ct, 40, 400)) return null;
  const label = typeof b.label === "string" ? b.label.trim().slice(0, 80) : "";
  return { id: b.id, label: label || "Passkey", salt: b.salt, iv: b.iv, ct: b.ct };
}

type Deps = {
  db: Db; prefix: string; signedIn: (c: Context<any>, next: Next) => Promise<any>; body: (c: Context) => Promise<any>;
  limit: (key: string) => boolean; vaultOn: () => boolean;
};

/** The approved application at :id if the signed-in user may use its vault: its owner, or a confirmed backup person. */
export async function vaultAccess(db: Db, prefix: string, appId: string, userId: string) {
  const a: any = await db.collection(prefix + "charity_applications").findOne({ _id: appId } as any);
  if (!a || a.status !== "approved") return null;
  if (a.user_id === userId) return { app: a, owner: true };
  const m = (a.btc_vault?.members ?? []).find((x: any) => x.user_id === userId && x.status === "confirmed");
  return m ? { app: a, owner: false } : null;
}

export function mountVaultKeys(app: Hono<any>, d: Deps) {
  const apps = d.db.collection<any>(d.prefix + "charity_applications");
  const invites = d.db.collection<any>(d.prefix + "vault_invites");
  const users = d.db.collection<any>(d.prefix + "users");
  void invites.createIndex({ expires_at: 1 }, { expireAfterSeconds: 30 * 86_400 }).catch(() => undefined);
  const access = (c: Context<any>) => vaultAccess(d.db, d.prefix, c.req.param("id")!, c.get("user")!._id);
  const nameOf = async (userId: string) => { const u = await users.findOne({ _id: userId }); return u?.contact_name || u?.email || (u?.wallets?.[0] ?? "A backup person"); };

  // Locked keys and who can claim. Each person gets their own locked copies; the key holder sees every copy's label.
  app.get("/applications/:id/btc-vault/keys", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac) return c.json({ error: "Application not found" }, 404);
    const uid = c.get("user")!._id;
    const keys = (ac.app.btc_vault?.keys ?? []) as any[];
    const members = (ac.app.btc_vault?.members ?? []) as any[];
    const open = ac.owner ? await invites.find({ application_id: ac.app._id, accepted_at: null, expires_at: { $gt: new Date() } }).toArray() : [];
    return c.json({
      owner: ac.owner,
      mine: keys.filter((k) => k.user_id === uid).map(({ id, label, salt, iv, ct, created_at }) => ({ id, label, salt, iv, ct, created_at })),
      all: ac.owner ? keys.map((k) => ({ id: k.id, label: k.label, user_id: k.user_id, created_at: k.created_at })) : undefined,
      members: ac.owner ? members.map((m) => ({ user_id: m.user_id, name: m.name, email: m.email ?? null, account: m.account ?? null, email_matches: !!m.email_matches,
        status: m.status, joined_at: m.joined_at, confirmed_at: m.confirmed_at ?? null })) : undefined,
      invites: ac.owner ? open.map((i) => ({ id: i._id, name: i.name, email: i.email ?? null, created_at: i.created_at, expires_at: i.expires_at })) : undefined,
    });
  });

  app.post("/applications/:id/btc-vault/keys", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac) return c.json({ error: "Application not found" }, 404);
    if (!ac.app.btc_vault?.xpub) return c.json({ error: "Set up your Bitcoin vault first." }, 400);
    if (!d.limit(`vk:${c.get("user")!._id}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const k = lockedKeyOf(await d.body(c));
    if (!k) return c.json({ error: "That locked key isn't valid." }, 400);
    const keys = (ac.app.btc_vault.keys ?? []) as any[];
    if (keys.some((x) => x.id === k.id)) return c.json({ error: "That passkey is already saved." }, 409);
    if (keys.length >= MAX_KEYS) return c.json({ error: `A vault can keep up to ${MAX_KEYS} locked keys. Remove one first.` }, 400);
    const r = await apps.updateOne(
      { _id: ac.app._id, "btc_vault.xpub": ac.app.btc_vault.xpub, "btc_vault.keys.id": { $ne: k.id }, $expr: { $lt: [{ $size: { $ifNull: ["$btc_vault.keys", []] } }, MAX_KEYS] } },
      { $push: { "btc_vault.keys": { ...k, user_id: c.get("user")!._id, created_at: new Date() } } as any });
    if (!r.modifiedCount) return c.json({ error: "That passkey is already saved, or the vault changed. Refresh and try again." }, 409);
    return c.json({ ok: true });
  });

  app.delete("/applications/:id/btc-vault/keys/:keyId", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac) return c.json({ error: "Application not found" }, 404);
    const key = (ac.app.btc_vault?.keys ?? []).find((k: any) => k.id === c.req.param("keyId"));
    if (!key || (!ac.owner && key.user_id !== c.get("user")!._id)) return c.json({ error: "Key not found" }, 404);
    await apps.updateOne({ _id: ac.app._id }, { $pull: { "btc_vault.keys": { id: key.id } } as any });
    return c.json({ ok: true });
  });

  // Invites (key holder only). The body carries the words locked with the one-time key the link's #fragment holds.
  app.post("/applications/:id/btc-vault/invites", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac?.owner) return c.json({ error: "Only your organization's key holder can invite a backup person." }, 403);
    if (!d.vaultOn()) return c.json({ error: "Bitcoin vaults aren't available right now." }, 503);
    if (!ac.app.btc_vault?.xpub) return c.json({ error: "Set up your Bitcoin vault first." }, 400);
    if (!d.limit(`vi:${ac.app._id}`)) return c.json({ error: "Too many invites. Try again in a few minutes." }, 429);
    const b = await d.body(c);
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
    const email = typeof b.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim()) ? b.email.trim().toLowerCase().slice(0, 200) : null;
    if (!name) return c.json({ error: "Enter their name." }, 400);
    if (!b64len(b.iv, 16, 16) || !b64len(b.ct, 40, 400)) return c.json({ error: "That invite isn't valid." }, 400);
    const open = await invites.countDocuments({ application_id: ac.app._id, accepted_at: null, expires_at: { $gt: new Date() } });
    if (open >= MAX_OPEN_INVITES) return c.json({ error: `You have ${MAX_OPEN_INVITES} open invites. Cancel one first.` }, 400);
    const id = randomBytes(24).toString("base64url");
    const now = new Date();
    await invites.insertOne({ _id: id, application_id: ac.app._id, name, email, iv: b.iv, ct: b.ct, xpub: ac.app.btc_vault.xpub,
      created_by: c.get("user")!._id, created_at: now, expires_at: new Date(now.getTime() + INVITE_DAYS * 86_400_000), accepted_at: null, accepted_by: null });
    return c.json({ id, expires_at: new Date(now.getTime() + INVITE_DAYS * 86_400_000) });
  });

  app.delete("/applications/:id/btc-vault/invites/:inviteId", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac?.owner) return c.json({ error: "Application not found" }, 404);
    const r = await invites.deleteOne({ _id: c.req.param("inviteId"), application_id: ac.app._id, accepted_at: null });
    return r.deletedCount ? c.json({ ok: true }) : c.json({ error: "Invite not found" }, 404);
  });

  // The invitee's side. Anyone signed in with the link can read the (locked) invite; accepting makes them a pending
  // backup person until the key holder confirms.
  const openInvite = async (id: string) => {
    const i = await invites.findOne({ _id: id });
    return i && !i.accepted_at && i.expires_at > new Date() ? i : null;
  };
  app.get("/vault-invites/:inviteId", d.signedIn, async (c) => {
    if (!d.limit(`vg:${c.get("user")!._id}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const i = await openInvite(c.req.param("inviteId"));
    if (!i) return c.json({ error: "This invite has expired or was already used. Ask for a new one." }, 404);
    const a = await apps.findOne({ _id: i.application_id }, { projection: { organization_name: 1, user_id: 1 } });
    if (!a) return c.json({ error: "This invite has expired or was already used. Ask for a new one." }, 404);
    if (a.user_id === c.get("user")!._id) return c.json({ error: "This is your own invite. Open it on your backup person's device, signed in as them." }, 400);
    return c.json({ organization_name: a.organization_name, name: i.name, xpub: i.xpub, iv: i.iv, ct: i.ct, expires_at: i.expires_at });
  });

  app.post("/vault-invites/:inviteId/accept", d.signedIn, async (c) => {
    const uid = c.get("user")!._id;
    if (!d.limit(`va:${uid}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const k = lockedKeyOf((await d.body(c)).key);
    if (!k) return c.json({ error: "Add your passkey first." }, 400);
    const i = await openInvite(c.req.param("inviteId"));
    if (!i) return c.json({ error: "This invite has expired or was already used. Ask for a new one." }, 404);
    const a = await apps.findOne({ _id: i.application_id });
    if (!a || a.status !== "approved" || a.btc_vault?.xpub !== i.xpub) return c.json({ error: "This invite is no longer valid. Ask for a new one." }, 409);
    if (a.user_id === uid) return c.json({ error: "This is your own invite." }, 400);
    if ((a.btc_vault?.members ?? []).some((m: any) => m.user_id === uid)) return c.json({ error: "You're already a backup person for this vault." }, 409);
    if ((a.btc_vault?.keys ?? []).length >= MAX_KEYS) return c.json({ error: "This vault has too many keys. Ask its key holder to remove one." }, 400);
    // Use the invite once (still unexpired), then record the person (pending) and their locked key in one write that
    // re-checks the vault: same key, not already a member, passkey not already saved, under the key cap. If that write
    // can't happen, give the invite back.
    const now = new Date();
    const used = await invites.updateOne({ _id: i._id, accepted_at: null, expires_at: { $gt: now } }, { $set: { accepted_at: now, accepted_by: uid } });
    if (!used.modifiedCount) return c.json({ error: "This invite was already used. Ask for a new one." }, 409);
    // Who actually accepted (not who the invite was meant for): the key holder checks this before confirming.
    const me = await users.findOne({ _id: uid });
    const account = { email: me?.email ?? null, wallet: me?.wallets?.[0] ?? null, name: me?.contact_name || null };
    const emailMatches = !!i.email && !!account.email && account.email.toLowerCase() === i.email;
    let added = false;
    try {
      const r = await apps.updateOne(
        { _id: a._id, status: "approved", user_id: { $ne: uid }, "btc_vault.xpub": i.xpub, "btc_vault.members.user_id": { $ne: uid }, "btc_vault.keys.id": { $ne: k.id },
          $expr: { $lt: [{ $size: { $ifNull: ["$btc_vault.keys", []] } }, MAX_KEYS] } },
        { $push: { "btc_vault.members": { user_id: uid, name: i.name, email: i.email ?? null, account, email_matches: emailMatches, status: "pending", invite_id: i._id, joined_at: now },
                   "btc_vault.keys": { ...k, user_id: uid, created_at: now } } as any });
      added = r.modifiedCount === 1;
    } finally {
      if (!added) await invites.updateOne({ _id: i._id, accepted_by: uid }, { $set: { accepted_at: null, accepted_by: null } });
    }
    if (!added) return c.json({ error: "This vault changed while you were accepting. Refresh and try again, or ask for a new invite." }, 409);
    await alertCharity(d.db, d.prefix, a._id, { kind: "vault_member_joined", title: `${i.name} accepted your Bitcoin vault invite`,
      body: `Your invite for ${i.name} was accepted by the account ${account.email ?? account.wallet ?? await nameOf(uid)}. They can claim only after you confirm them on your Bitcoin vault page. Confirm only if that account is really theirs; if not, remove them there.`,
      link: "/dashboard", dedupe: `vault-member:${a._id}:${uid}` });
    return c.json({ ok: true, organization_name: a.organization_name, status: "pending" });
  });

  // The key holder confirms or removes a backup person. Removing one also removes their locked keys.
  app.post("/applications/:id/btc-vault/members/:userId/confirm", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac?.owner) return c.json({ error: "Application not found" }, 404);
    const r = await apps.updateOne({ _id: ac.app._id, "btc_vault.members.user_id": c.req.param("userId") },
      { $set: { "btc_vault.members.$.status": "confirmed", "btc_vault.members.$.confirmed_at": new Date() } });
    return r.matchedCount ? c.json({ ok: true }) : c.json({ error: "Backup person not found" }, 404);
  });
  app.delete("/applications/:id/btc-vault/members/:userId", d.signedIn, async (c) => {
    const ac = await access(c);
    if (!ac?.owner) return c.json({ error: "Application not found" }, 404);
    const uid = c.req.param("userId");
    const r = await apps.updateOne({ _id: ac.app._id }, { $pull: { "btc_vault.members": { user_id: uid }, "btc_vault.keys": { user_id: uid } } as any });
    return r.modifiedCount ? c.json({ ok: true }) : c.json({ error: "Backup person not found" }, 404);
  });

  // Vaults the signed-in person can claim from as a backup person (their way into the vault page).
  app.get("/my-vaults", d.signedIn, async (c) => {
    const uid = c.get("user")!._id;
    const rows = await apps.find({ "btc_vault.members.user_id": uid, status: "approved" }, { projection: { organization_name: 1, "btc_vault.members": 1 } }).toArray();
    return c.json({ vaults: rows.map((a) => ({ application_id: a._id, organization_name: a.organization_name, status: (a.btc_vault?.members ?? []).find((m: any) => m.user_id === uid)?.status ?? "pending" })) });
  });
}
