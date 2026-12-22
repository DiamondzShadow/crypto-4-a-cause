// c4c-api: the Crypto 4 a Cause backend, self-hosted (replaces the Lovable-managed Supabase project).
//
// Accounts (email + password, session cookie), charity applications, admin review, donor profiles and the
// donation ledger, stored in MongoDB database `c4c` next to c4c-verify-api's attestations. The site serves
// it from the same origin at /api, so the session cookie never leaves crypto4ac.com.
//
// Donations are recorded `pending` and only this server moves them to `confirmed` or `failed`, after
// reading the Polygon receipt and finding a matching ERC-20 Transfer (see donations.ts).
import { Hono, type Context, type Next } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { lockedKeyOf, mountVaultKeys, vaultAccess } from "./vaultKeys";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { ARBITRUM_CHAIN_ID, LIVE_ASSETS, USDC_ADDRESSES, charityClaims, syncGiftStates, verifyDonation } from "./donations";
import { createPublicClient, type Hex } from "viem";
import { rpcTransport } from "./rpc";
import { arbitrum } from "viem/chains";

/** Arbitrum client for checking smart-account signatures (ERC-1271 / ERC-6492) at sign-in. */
const arbitrumClient = () => createPublicClient({ chain: arbitrum, transport: rpcTransport(42161) });
import { claimTerms, gaslessClaimsEnabled, submitSignedClaim } from "./claims";
import { blockers, charityChecks, taxCheck } from "./charityChecks";
import { irsReady, isUS, lookupEin, normalizeEin, type IrsRecord } from "./irs";
import type { VerifyApi } from "./verifyClient";
import { ownershipMessage, signerOf } from "./signatures";
import { MAX_SATS, MIN_SATS, PAYOUTS, RELAY_MIN_SATS, btcEnabled, createBtcOrder, createRelayOrder, exchangeBufferSats, isBtcAddress, isPayout, refreshBtcOrder, setCharityOnBase } from "./btc";
import { relayEnabled } from "./btcRelay";
import { claimVault, createVaultOrder, vaultEnabled, vaultStatus } from "./btcVault";
import { isVaultXpub } from "./vaultCore";
import { alertCharity, emailEnabled } from "./alerts";
import { CHURCH_CRITERIA, CHURCH_STATEMENT_VERSION, churchStatement, churchStatus, publicRoute, routeChecks, routeFields, routeOf, routeReview } from "./charityRoutes";

export const CATEGORIES = ["education", "health", "environment", "humanitarian", "animals", "arts_culture", "community", "religious", "other"] as const;
const STATUSES = ["pending", "under_review", "approved", "rejected"] as const;
const SESSION_COOKIE = "c4c_session";
const SESSION_DAYS = 30;
/** The Charity Listing Agreement version applicants must accept (docs/legal/charity-listing-agreement.md). */
export const AGREEMENT_VERSION = "2026-12-06";

export interface Config {
  /** Opens the church route (charityRoutes.ts). Off until the privacy policy and terms are updated and counsel signs off. */
  churchRoute?: boolean;
  /** Tests: check a sign-in signature without a chain. */
  verifyWalletSignature?: (address: string, message: string, signature: string) => Promise<boolean>;
  db: Db;
  /** Origins allowed to send state-changing requests (the site itself, plus local dev). */
  origins: string[];
  /** Set the Secure flag on the session cookie (off only for local http tests). */
  secureCookie: boolean;
  /** Reads a charity's verification attestation from c4c-verify-api. */
  verification: (applicationId: string) => Promise<{ verified: boolean } | null>;
  /** Confirms one donation against the chain it was made on (donations.ts). */
  verify?: (db: Db, donationId: string, attempts: number) => Promise<unknown>;
  /** Test seams for USDC claims on Arbitrum (default: the real CharityClaims calls in ./claims). */
  claimTerms?: typeof claimTerms;
  submitClaim?: typeof submitSignedClaim;
  /** Test seams for Bitcoin donations (default: the real Gateway / Base implementations in ./btc). */
  exchangeBufferSats?: () => Promise<number>;
  createBtcOrder?: typeof createBtcOrder;
  createRelayOrder?: typeof createRelayOrder;
  /** Test seams for charity Bitcoin vaults (default: mempool.space and the real broadcast). */
  vaultLookup?: Parameters<typeof vaultStatus>[3];
  vaultTip?: Parameters<typeof vaultStatus>[4];
  vaultBroadcast?: Parameters<typeof claimVault>[5];
  vaultPrecheck?: Parameters<typeof claimVault>[6];
  vaultEnabled?: () => boolean;
  /** Whether exchange donors get a relay address (default: C4C_BTC_RELAY_XPRV is set). */
  relayEnabled?: () => boolean;
  refreshBtcOrder?: typeof refreshBtcOrder;
  setCharityOnBase?: typeof setCharityOnBase;
  /** Emails that are made admins when they sign up or sign in (C4C_ADMIN_EMAILS). */
  adminEmails?: string[];
  /** c4c-verify-api with the shared secret (wallet proofs and KYB go through this server only). */
  verifyApi?: VerifyApi;
  /** IRS Publication 78 lookup (default: the downloaded file; undefined = not loaded). */
  irsLookup?: (ein: string) => IrsRecord | null | undefined;
  /** Prefix for every collection name (tests use one so they never touch real data). */
  prefix?: string;
}

/** An account: email and password, a wallet (thirdweb sign-in), or both once a wallet is linked. */
type User = { _id: string; email?: string | null; contact_name: string; password_hash?: string; wallets?: string[]; created_at: Date };
type Vars = { user: User | null };

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const isWallet = (s: unknown): s is string => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const optStr = (v: unknown, max: number) => str(v, max) || null;
/** Mongo documents carry `_id`; the site expects `id`. */
/**
 * Smallest Bitcoin gift we plan for a charity's vault. Each gift is its own coin, and claiming spends every coin at
 * roughly 100 vbytes of network fee; below about 0.0001 BTC a coin can cost much of its value to claim.
 */
export const VAULT_MIN_SATS = 10_000;
const out = <T extends { _id: string }>(d: T) => {
  const { _id, ...rest } = d as any;
  delete rest.password_hash;
  return { id: _id, ...rest };
};
const publicUser = (u: User, roles: string[], home: string | null = null) => ({ id: u._id, email: u.email ?? null, wallets: u.wallets ?? [], user_metadata: { contact_name: u.contact_name }, roles, home });

/** Fixed-window limiter per key, for sign-in and sign-up. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.until < now) {
      hits.set(key, { n: 1, until: now + windowMs });
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
      return true;
    }
    return ++h.n <= max;
  };
}

/** The application fields a charity fills in. Status, owner and timestamps are the server's. */
function applicationFields(b: any, opts: { churchRoute: boolean } = { churchRoute: false }) {
  const f = {
    organization_name: str(b.organization_name, 200),
    registration_number: str(b.registration_number, 100) || "verified-via-kyb",
    tax_id: optStr(b.tax_id, 100),
    website: optStr(b.website, 300),
    category: str(b.category, 40),
    contact_name: str(b.contact_name, 100),
    contact_email: str(b.contact_email, 255).toLowerCase(),
    contact_phone: optStr(b.contact_phone, 40),
    address_line1: str(b.address_line1, 200),
    address_line2: optStr(b.address_line2, 200),
    city: str(b.city, 100),
    state_province: optStr(b.state_province, 100),
    postal_code: str(b.postal_code, 20),
    country: str(b.country, 100),
    wallet_address: str(b.wallet_address, 42),
    preferred_fiat_currency: str(b.preferred_fiat_currency, 10) || "USD",
    mission_statement: str(b.mission_statement, 2000),
    annual_budget: optStr(b.annual_budget, 100),
    how_heard_about_us: optStr(b.how_heard_about_us, 500),
  };
  const missing = (["organization_name", "contact_name", "contact_email", "address_line1", "city", "postal_code", "country", "mission_statement"] as const).filter((k) => !f[k]);
  if (missing.length) return { error: `Missing ${missing.join(", ")}` };
  if (!(CATEGORIES as readonly string[]).includes(f.category)) return { error: "Unknown category" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contact_email)) return { error: "Contact email is not valid" };
  if (!isWallet(f.wallet_address)) return { error: "Payout wallet must be a 0x address" };
  const rt = routeFields(b, opts);
  if ("error" in rt) return { error: rt.error };
  // A fiscally sponsored project gives its sponsor's EIN instead (the sponsor is the IRS-listed charity).
  if (isUS(f.country) && rt.route !== "fiscal_sponsor") {
    const ein = normalizeEin(f.tax_id);
    if (!ein) return { error: "US organizations: enter your EIN (9 digits, like 12-3456789)." };
    f.tax_id = `${ein.slice(0, 2)}-${ein.slice(2)}`;
  }
  return { fields: { ...f, ...rt.fields } };
}

export async function ensureIndexes(db: Db, prefix = "") {
  const col = (n: string) => db.collection(prefix + n);
  await Promise.all([
    (async () => {
      // Email is unique when present; wallet-only accounts have none (an older plain unique index is replaced).
      const ix = await col("users").indexes().catch(() => [] as any[]);
      const old = ix.find((i: any) => i.name === "email_1");
      if (old && !old.partialFilterExpression) await col("users").dropIndex("email_1");
      await col("users").createIndex({ email: 1 }, { name: "email_1", unique: true, partialFilterExpression: { email: { $type: "string" } } });
    })(),
    col("users").createIndex({ wallets: 1 }, { unique: true, partialFilterExpression: { wallets: { $exists: true } } }),
    col("wallet_nonces").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    col("sessions").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    col("user_roles").createIndex({ user_id: 1, role: 1 }, { unique: true }),
    col("charity_applications").createIndex({ user_id: 1, created_at: -1 }),
    col("charity_applications").createIndex({ status: 1 }),
    col("donor_profiles").createIndex({ user_id: 1 }, { unique: true }),
    col("donations").createIndex({ tx_hash: 1 }, { unique: true }),
    col("donations").createIndex({ donor_user_id: 1 }),
    col("donations").createIndex({ status: 1 }),
    col("donations").createIndex({ charity_wallet: 1, status: 1 }),
    col("btc_orders").createIndex({ status: 1, updated_at: 1 }),
    col("btc_orders").createIndex({ status: 1, next_check_at: 1 }),
    col("btc_orders").createIndex({ mode: 1, relay_state: 1, leftover_check_at: 1 }),
    col("btc_orders").createIndex({ refund_address: 1, created_at: -1 }),
    // Each relay address belongs to exactly one order.
    col("btc_orders").createIndex({ relay_index: 1 }, { unique: true, partialFilterExpression: { relay_index: { $exists: true } } }),
    col("btc_orders").createIndex({ charity_application_id: 1, mode: 1, created_at: 1 }),
    col("alerts").createIndex({ user_id: 1, created_at: -1 }),
    col("alerts").createIndex({ dedupe: 1 }, { unique: true, partialFilterExpression: { dedupe: { $type: "string" } } }),
    col("alerts").createIndex({ emailed_at: 1, created_at: 1 }),
    col("btc_vault_claims").createIndex({ application_id: 1, created_at: -1 }),
  ]);
}

export function createApp(cfg: Config) {
  const { db } = cfg;
  const p = cfg.prefix ?? "";
  const users = db.collection<User>(p + "users");
  const sessions = db.collection<{ _id: string; user_id: string; expires_at: Date }>(p + "sessions");
  const roles = db.collection<{ user_id: string; role: string }>(p + "user_roles");
  const apps = db.collection<any>(p + "charity_applications");
  const donors = db.collection<any>(p + "donor_profiles");
  const donations = db.collection<any>(p + "donations");
  const verify = cfg.verify ?? verifyDonation;
  const authLimit = limiter(20, 15 * 60_000);
  const btcLimit = limiter(10, 60 * 60_000);
  const setCharityBase = cfg.setCharityOnBase ?? setCharityOnBase;

  const app = new Hono<{ Variables: Vars }>().basePath("/api");
  const ip = (c: Context) => c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

  // Cross-site requests can't change anything: writes must come from the site's own origin as JSON.
  app.use("*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      if (!origin || !cfg.origins.includes(origin)) return c.json({ error: "Request refused" }, 403);
      if (!(c.req.header("content-type") ?? "").startsWith("application/json")) return c.json({ error: "Send JSON" }, 415);
    }
    c.set("user", null);
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      const s = await sessions.findOne({ _id: hashToken(token), expires_at: { $gt: new Date() } });
      if (s) c.set("user", await users.findOne({ _id: s.user_id }));
    }
    await next();
  });

  const signedIn = async (c: Context<{ Variables: Vars }>, next: Next) => {
    if (!c.get("user")) return c.json({ error: "Sign in first" }, 401);
    await next();
  };
  const rolesOf = async (userId: string) => (await roles.find({ user_id: userId }).toArray()).map((r) => r.role);
  const isAdmin = async (userId: string) => !!(await roles.findOne({ user_id: userId, role: "admin" }));
  const adminOnly = async (c: Context<{ Variables: Vars }>, next: Next) => {
    const u = c.get("user");
    if (!u) return c.json({ error: "Sign in first" }, 401);
    if (!(await isAdmin(u._id))) return c.json({ error: "Admins only" }, 403);
    await next();
  };

  const adminEmails = new Set((cfg.adminEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean));
  /** Owner-designated admins get the role the first time they sign up or sign in. */
  async function grantConfiguredAdmin(u: User) {
    if (!u.email || !adminEmails.has(u.email)) return;
    await roles.updateOne({ user_id: u._id, role: "admin" }, { $setOnInsert: { user_id: u._id, role: "admin" } }, { upsert: true });
  }

  /** Where the masthead's account link goes: the review desk, the charity or donor dashboard, or nowhere yet. */
  async function homeOf(u: User, r: string[]) {
    if (r.includes("admin")) return "/admin";
    if (await apps.findOne({ user_id: u._id }, { projection: { _id: 1 } })) return "/dashboard";
    if (await donors.findOne({ user_id: u._id }, { projection: { _id: 1 } })) return "/donor-dashboard";
    const v = await apps.findOne({ "btc_vault.members.user_id": u._id }, { projection: { _id: 1 } });
    if (v) return `/vault/${v._id}`;
    return null;
  }
  const account = async (u: User) => { const r = await rolesOf(u._id); return publicUser(u, r, await homeOf(u, r)); };

  async function startSession(c: Context, userId: string) {
    const token = randomBytes(32).toString("base64url");
    await sessions.insertOne({ _id: hashToken(token), user_id: userId, expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000) });
    setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: cfg.secureCookie, sameSite: "Lax", path: "/api", maxAge: SESSION_DAYS * 86_400 });
  }
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) ?? {};

  app.get("/health", (c) => c.json({ ok: true }));

  // ---- accounts
  app.post("/auth/signup", async (c) => {
    if (!authLimit(`up:${ip(c)}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const b = await body(c);
    const email = str(b.email, 255).toLowerCase();
    const password = typeof b.password === "string" ? b.password : "";
    const contact_name = str(b.contact_name, 100);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: "Enter a valid email" }, 400);
    if (password.length < 6 || password.length > 200) return c.json({ error: "Password must be at least 6 characters" }, 400);
    const user: User = { _id: randomUUID(), email, contact_name, password_hash: await Bun.password.hash(password), created_at: new Date() };
    try {
      await users.insertOne(user);
    } catch (e: any) {
      if (e?.code === 11000) return c.json({ error: "User already registered" }, 409);
      throw e;
    }
    await grantConfiguredAdmin(user);
    await startSession(c, user._id);
    return c.json({ user: await account(user) });
  });

  app.post("/auth/signin", async (c) => {
    const b = await body(c);
    const email = str(b.email, 255).toLowerCase();
    if (!authLimit(`in:${ip(c)}`) || !authLimit(`in:${email}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const user = await users.findOne({ email });
    const ok = user && user.password_hash && typeof b.password === "string" && (await Bun.password.verify(b.password, user.password_hash));
    if (!ok) return c.json({ error: "Invalid login credentials" }, 401);
    await grantConfiguredAdmin(user);
    await startSession(c, user._id);
    return c.json({ user: await account(user) });
  });

  // ---- sign in with a wallet (thirdweb: email, Google, passkey or any wallet). The server issues a one-time message,
  // the wallet signs it, and the signature is checked here (EOAs, and smart accounts through ERC-1271/6492).
  const nonces = db.collection<{ _id: string; address: string; message: string; expires_at: Date }>(p + "wallet_nonces");
  const walletMessage = (address: string, nonce: string, issued: Date) =>
    `Sign in to Crypto 4 A Cause\n\nThis signature only proves you hold this wallet. It does not send a transaction or cost anything.\n\nWallet: ${address}\nNonce: ${nonce}\nIssued: ${issued.toISOString()}`;
  const checkSignature = cfg.verifyWalletSignature ?? (async (address: string, message: string, signature: string) => {
    if ((await signerOf(message, signature)) === address.toLowerCase()) return true;
    return arbitrumClient().verifyMessage({ address: address as Hex, message, signature: signature as Hex }).catch(() => false);
  });

  app.post("/auth/wallet/message", async (c) => {
    const b = await body(c);
    if (!isWallet(b.address)) return c.json({ error: "address must be a 0x address" }, 400);
    if (!authLimit(`wm:${ip(c)}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const nonce = randomBytes(16).toString("hex"), issued = new Date();
    const message = walletMessage(b.address, nonce, issued);
    await nonces.insertOne({ _id: nonce, address: b.address.toLowerCase(), message, expires_at: new Date(issued.getTime() + 10 * 60_000) });
    return c.json({ nonce, message });
  });

  // Sign in (or create a wallet account), or, when already signed in and link is true, add the wallet to this account.
  app.post("/auth/wallet", async (c) => {
    const b = await body(c);
    if (!isWallet(b.address) || typeof b.nonce !== "string" || typeof b.signature !== "string") return c.json({ error: "address, nonce and signature are required" }, 400);
    if (!authLimit(`w:${ip(c)}`)) return c.json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    const address = b.address.toLowerCase();
    const n = await nonces.findOneAndDelete({ _id: str(b.nonce, 64), address });
    if (!n || n.expires_at < new Date()) return c.json({ error: "That sign-in request expired. Try again." }, 400);
    if (!(await checkSignature(address, n.message, b.signature))) return c.json({ error: "The signature doesn't match this wallet." }, 401);
    const owner = await users.findOne({ wallets: address });
    const me = c.get("user");
    if (b.link) {
      if (!me) return c.json({ error: "Sign in first" }, 401);
      if (owner && owner._id !== me._id) return c.json({ error: "This wallet already signs in to another account." }, 409);
      await users.updateOne({ _id: me._id }, { $addToSet: { wallets: address } });
      return c.json({ user: await account((await users.findOne({ _id: me._id }))!) });
    }
    let user = owner;
    if (!user) {
      user = { _id: randomUUID(), contact_name: "", wallets: [address], created_at: new Date() };
      await users.insertOne(user);
    }
    await startSession(c, user._id);
    return c.json({ user: await account(user) });
  });

  app.post("/auth/signout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await sessions.deleteOne({ _id: hashToken(token) });
    deleteCookie(c, SESSION_COOKIE, { path: "/api" });
    return c.json({ ok: true });
  });

  app.get("/auth/me", async (c) => {
    const u = c.get("user");
    return c.json({ user: u ? await account(u) : null });
  });

  // ---- public reads (no personal data)
  const PUBLIC_CHARITY = { _id: 1, organization_name: 1, category: 1, mission_statement: 1, wallet_address: 1, website: 1, btc_payout: 1, country: 1, tax_id: 1, route: 1, route_expires_at: 1, "group_exemption.central_name": 1, "fiscal_sponsor.sponsor_name": 1 };
  // Whether a charity takes Bitcoin into its own vault (the key itself is never public).
  // How each charity was verified is shown to donors as one line (charityRoutes.publicRoute); the route's own fields stay private.
  const publicCharity = (a: any) => {
    const { btc_vault, group_exemption: _g, fiscal_sponsor: _f, route: _r, route_expires_at: _e, country: _c, tax_id: _t, ...rest } = out(a);
    const ein = normalizeEin(a.tax_id);
    return { ...rest, btc_vault: !!btc_vault?.xpub, verified_by: publicRoute(a, !!ein && !!irs(ein)) };
  };
  // Our own test listings (named "… (internal test)") stay out of public lists and figures. A page asks for them only
  // when it needs one by name: a donation link that points at it, or a donor's own past gifts.
  const TEST_LISTING = /\(internal test\)/i;
  const approved = (withTests: boolean) => (withTests ? { status: "approved" } : { status: "approved", organization_name: { $not: TEST_LISTING } });
  app.get("/charities", async (c) => {
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 500, 1), 500);
    const rows = await apps.find(approved(c.req.query("include") === "tests"), { projection: { ...PUBLIC_CHARITY, "btc_vault.xpub": 1 } }).sort({ created_at: -1 }).limit(limit).toArray();
    return c.json(rows.map(publicCharity));
  });

  // What the apply form offers: the church route opens only when the server enables it.
  app.get("/apply-options", (c) => c.json({ church_route_open: !!cfg.churchRoute }));

  app.get("/stats", async (c) => {
    // Gifts to our own test listings aren't counted either.
    const tests = await apps.distinct("_id", { organization_name: TEST_LISTING });
    const real = { status: "confirmed", charity_application_id: { $nin: tests } };
    const [charities, donationsConfirmed, usdc] = await Promise.all([
      apps.countDocuments(approved(false)),
      donations.countDocuments(real),
      donations.aggregate([{ $match: { ...real, token_address: { $in: USDC_ADDRESSES }, claim_state: { $nin: ["waiting", "reclaimed"] } } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
    ]);
    // Only USDC has a fixed dollar value, so "granted" counts confirmed USDC donations the charity has received:
    // a gift still waiting to be claimed, or taken back by its donor, isn't granted.
    return c.json({ charities, donations_confirmed: donationsConfirmed, granted_usd: usdc[0]?.total ?? 0 });
  });

  app.get("/charities/received", async (c) => {
    const wallet = c.req.query("wallet") ?? "";
    if (!isWallet(wallet)) return c.json({ error: "wallet must be a 0x address" }, 400);
    const rows = await donations.aggregate([
      // A gift still waiting in CharityClaims (or taken back by its donor) hasn't reached the charity yet.
      { $match: { charity_wallet: wallet.toLowerCase(), status: "confirmed", claim_state: { $nin: ["waiting", "reclaimed"] } } },
      { $group: { _id: "$token_address", total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]).toArray();
    const byToken: Record<string, number> = {};
    let count = 0;
    for (const r of rows) { byToken[r._id] = r.total; count += r.count; }
    return c.json({ byToken, count });
  });

  // ---- charity applications (owner)
  app.get("/applications/mine", signedIn, async (c) => {
    const rows = await apps.find({ user_id: c.get("user")!._id }).sort({ created_at: -1 }).toArray();
    return c.json(rows.map(out));
  });

  app.get("/applications/:id", signedIn, async (c) => {
    const u = c.get("user")!;
    const a = await apps.findOne({ _id: c.req.param("id") });
    if (!a || (a.user_id !== u._id && !(await isAdmin(u._id)))) return c.json({ error: "Application not found" }, 404);
    return c.json(out(a));
  });

  app.post("/applications", signedIn, async (c) => {
    const b = await body(c);
    if (b.agreement_version !== AGREEMENT_VERSION) return c.json({ error: "Please accept the current Charity Listing Agreement" }, 400);
    const r = applicationFields(b, { churchRoute: !!cfg.churchRoute });
    if ("error" in r) return c.json({ error: r.error }, 400);
    const now = new Date();
    const doc = {
      _id: randomUUID(), ...r.fields, wallet_address: r.fields.wallet_address.toLowerCase(), user_id: c.get("user")!._id,
      status: "pending", admin_notes: null, created_at: now, updated_at: now,
      agreement: { version: AGREEMENT_VERSION, accepted_at: now, ip: ip(c) },
    };
    await apps.insertOne(doc);
    return c.json({ id: doc._id });
  });

  app.patch("/applications/:id", signedIn, async (c) => {
    const a = await apps.findOne({ _id: c.req.param("id"), user_id: c.get("user")!._id });
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (a.status !== "pending" && a.status !== "under_review") return c.json({ error: "This application has already been processed and cannot be edited." }, 409);
    const b = await body(c);
    // An edit that doesn't mention the route (an older form) keeps the route and its details as they are.
    if (b.route === undefined) Object.assign(b, { route: routeOf(a), group_exemption: (a as any).group_exemption, fiscal_sponsor: (a as any).fiscal_sponsor, church: (a as any).church });
    const r = applicationFields(b, { churchRoute: !!cfg.churchRoute || routeOf(a) === "church" });
    if ("error" in r) return c.json({ error: r.error }, 400);
    // The payout wallet was proven by signature for this application; a different one needs a new application.
    if (r.fields.wallet_address.toLowerCase() !== a.wallet_address.toLowerCase()) return c.json({ error: "The payout wallet can't be changed here. Submit a new application for a different wallet." }, 400);
    const { wallet_address: _w, ...fields } = r.fields as any;
    // A reviewer's route confirmation (and the officer's church statement) belongs to the route details they saw:
    // changing the route, the denomination, the sponsor or the church details clears them.
    const routeKey = (x: any) => JSON.stringify([routeOf(x), x.group_exemption ?? null, x.fiscal_sponsor ?? null,
      x.church ? { kind: x.church.kind, worship_address: x.church.worship_address, service_schedule: x.church.service_schedule, affiliated_church: x.church.affiliated_church } : null]);
    const unset: Record<string, ""> = {};
    if (routeKey(fields) !== routeKey(a)) unset.route_review = "";
    else if (fields.church && (a as any).church?.statement) fields.church = { ...fields.church, statement: (a as any).church.statement };
    await apps.updateOne({ _id: a._id, status: a.status }, { $set: { ...fields, updated_at: new Date() }, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
    return c.json({ ok: true });
  });

  // How the charity receives Bitcoin donations: USDC or cbBTC on Base, to its verified wallet. Orders already
  // started keep the payout they were made with.
  app.put("/applications/:id/btc-payout", signedIn, async (c) => {
    const a = await apps.findOne({ _id: c.req.param("id"), user_id: c.get("user")!._id });
    if (!a) return c.json({ error: "Application not found" }, 404);
    const payout = (await body(c)).payout;
    if (!isPayout(payout) && payout !== "btc") return c.json({ error: "payout must be usdc, cbbtc or btc" }, 400);
    if (payout === "btc" && !(a as any).btc_vault?.xpub) return c.json({ error: "Set up your Bitcoin vault before choosing Bitcoin." }, 409);
    await apps.updateOne({ _id: a._id }, { $set: { btc_payout: payout, updated_at: new Date() } });
    return c.json({ ok: true, btc_payout: payout });
  });

  // ---- charity Bitcoin vault (keys made in the charity's browser; the server only ever sees the public key)
  const ownApproved = async (c: Context<{ Variables: Vars }>) => {
    const a: any = await apps.findOne({ _id: c.req.param("id"), user_id: c.get("user")!._id });
    return a && a.status === "approved" ? a : null;
  };
  const vaultOn = () => (cfg.vaultEnabled ?? vaultEnabled)();

  // ---- charity checks: what's verified, what's left, and what blocks approval (see charityChecks.ts)
  const irs = (ein: string) => (cfg.irsLookup ? cfg.irsLookup(ein) : irsReady() ? lookupEin(ein) : undefined);
  const verificationOf = async (id: string) => {
    if (cfg.verifyApi) return cfg.verifyApi.verification(id).catch(() => null);
    return cfg.verification(id).catch(() => null);
  };
  const checksFor = async (a: any) => {
    const v = await verificationOf(a._id);
    const tax = taxCheck(a, irs);
    const checks = charityChecks(a, v, tax, routeChecks(a, irs));
    return { checks, blockers: blockers(checks), tax, verification: v };
  };
  const ownApp = async (c: Context<{ Variables: Vars }>) =>
    (await apps.findOne({ _id: c.req.param("id"), user_id: c.get("user")!._id })) as any;
  /**
   * Read access for the pages a charity sees: the charity itself, or an admin viewing them as the charity (the review
   * desk's "see it as the charity sees it"). Only GET routes use this; every action stays with the charity's own sign-in.
   */
  const viewableApp = async (c: Context<{ Variables: Vars }>) => {
    const u = c.get("user")!;
    const a: any = await apps.findOne({ _id: c.req.param("id") });
    return a && (a.user_id === u._id || (await isAdmin(u._id))) ? a : null;
  };

  app.get("/applications/:id/checks", signedIn, async (c) => {
    const a = await viewableApp(c);
    if (!a) return c.json({ error: "Application not found" }, 404);
    const r = await checksFor(a);
    return c.json({ checks: r.checks, ready: r.blockers.required.length === 0 && r.blockers.review.length === 0, pending_wallet: a.pending_wallet?.address ?? null });
  });

  // Payout-wallet proof, through this server so it can only be for the application's own wallet.
  app.post("/applications/:id/wallet-proof", signedIn, async (c) => {
    const a = await ownApp(c);
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (!cfg.verifyApi) return c.json({ error: "Wallet verification is unavailable right now." }, 503);
    const b = await body(c);
    const nonce = str(b.nonce, 100), signature = str(b.signature, 300);
    if (!nonce || !/^0x[0-9a-fA-F]{130,}$/.test(signature)) return c.json({ error: "nonce and signature required" }, 400);
    const signer = await signerOf(ownershipMessage(nonce), signature);
    if (signer !== a.wallet_address.toLowerCase()) return c.json({ error: `That signature isn't from your payout wallet ${a.wallet_address}. Connect that wallet and sign again.` }, 400);
    const r = await cfg.verifyApi.walletProof(a._id, a.wallet_address, nonce, signature);
    if (!r.verified) return c.json({ error: r.error ?? "The wallet proof couldn't be recorded. Please try again." }, 502);
    return c.json({ verified: true });
  });

  app.post("/applications/:id/kyb-token", signedIn, async (c) => {
    const a = await ownApp(c);
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (!cfg.verifyApi) return c.json({ error: "Business verification is unavailable right now." }, 503);
    try {
      return c.json(await cfg.verifyApi.kybToken(a._id));
    } catch (e: any) {
      console.error(`kyb token ${a._id}:`, e?.message ?? e);
      return c.json({ error: "Business verification couldn't start. Please try again shortly." }, 502);
    }
  });

  // A new payout wallet for an approved charity: proven by signature here, switched only after a reviewer approves.
  // Gifts already waiting under the old wallet stay claimable by the old wallet.
  app.post("/applications/:id/wallet-change", signedIn, async (c) => {
    const a = await ownApp(c);
    if (!a || a.status !== "approved") return c.json({ error: "Only an approved charity can change its payout wallet." }, 404);
    const b = await body(c);
    const wallet = str(b.wallet, 42).toLowerCase();
    const nonce = str(b.nonce, 100), signature = str(b.signature, 300);
    if (!isWallet(wallet)) return c.json({ error: "wallet must be a 0x address" }, 400);
    if (wallet === a.wallet_address.toLowerCase()) return c.json({ error: "That's already your payout wallet." }, 400);
    if ((await signerOf(ownershipMessage(nonce), signature)) !== wallet) return c.json({ error: "Sign with the new wallet to prove you control it." }, 400);
    await apps.updateOne({ _id: a._id }, { $set: { pending_wallet: { address: wallet, nonce, signature, requested_at: new Date(), requested_by: c.get("user")!._id }, updated_at: new Date() } });
    return c.json({ ok: true, pending_wallet: wallet });
  });

  // ---- charity USDC claims: gifts wait in CharityClaims on Polygon until the charity's wallet claims them,
  // accepting the platform fee each gift was made with. The claim itself is signed in the charity's browser.
  app.get("/applications/:id/usdc-gifts", signedIn, async (c) => {
    const v: any = await viewableApp(c);
    const a: any = v?.status === "approved" ? v : null;
    if (!a) return c.json({ error: "Application not found" }, 404);
    const claims = charityClaims();
    if (!claims) return c.json({ enabled: false, gifts: [] });
    const rows = await donations
      .find({ charity_application_id: a._id, status: "confirmed", claim_gift_id: { $exists: true } })
      .sort({ created_at: -1 }).limit(500).toArray();
    await syncGiftStates(db, rows, p + "donations").catch((e) => console.error("gift states:", e?.message ?? e));
    const termsOf = (w: string) => (cfg.claimTerms ?? claimTerms)(w).catch((e: any) => { console.error("claim terms:", e?.message ?? e); return null; });
    const terms = await termsOf(a.wallet_address);
    // Gifts made to an earlier payout wallet are claimed by that wallet, with its own nonce and lock.
    const earlier = [...new Set(rows.filter((r) => r.claim_state === "waiting" && r.charity_wallet !== a.wallet_address.toLowerCase()).map((r) => r.charity_wallet as string))];
    const terms_by_wallet: Record<string, unknown> = { [a.wallet_address.toLowerCase()]: terms };
    for (const w of earlier) terms_by_wallet[w] = await termsOf(w);
    return c.json({
      enabled: true, contract: claims, chain_id: ARBITRUM_CHAIN_ID, wallet: a.wallet_address, gasless: gaslessClaimsEnabled(), terms, terms_by_wallet,
      wallets: [a.wallet_address.toLowerCase(), ...((a.wallet_history ?? []).map((h: any) => h.from))],
      gifts: rows.map((r) => ({
        id: r._id, gift_id: r.claim_gift_id, state: r.claim_state, amount: r.amount, amount_raw: r.amount_raw, charity_wallet: r.charity_wallet,
        fee_bps: r.claim_fee_bps ?? null, created_at: r.created_at, tx_hash: r.tx_hash,
      })),
    });
  });

  // The charity signed a claim in its browser; submit it and pay the gas. The signature names the gifts, where the
  // money goes and a deadline, so nothing here can change them. Only the charity's own signed-in account can ask.
  app.post("/applications/:id/usdc-gifts/claim", signedIn, async (c) => {
    const a = await ownApproved(c);
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (!charityClaims() || !gaslessClaimsEnabled()) return c.json({ error: "Claiming without gas isn't available right now. Claim from your wallet instead." }, 503);
    const b = await body(c);
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (!ids.length || ids.length > 200 || !ids.every((x: string) => /^[1-9][0-9]{0,30}$/.test(x))) return c.json({ error: "ids must be 1 to 200 gift ids" }, 400);
    if (!isWallet(b.to)) return c.json({ error: "to must be a 0x address" }, 400);
    if (!/^[0-9]{1,12}$/.test(String(b.deadline ?? ""))) return c.json({ error: "deadline must be a unix time" }, 400);
    if (typeof b.signature !== "string" || !/^0x[0-9a-fA-F]{130,2000}$/.test(b.signature)) return c.json({ error: "signature is missing" }, 400);
    // Only gifts recorded for this charity: the contract checks too, but this keeps the keeper from paying for junk.
    // The wallet the gifts were made to: the current payout wallet, or an earlier one (gifts stay with the wallet).
    const wallets = [a.wallet_address.toLowerCase(), ...((a.wallet_history ?? []).map((h: any) => h.from))];
    const charityWallet = isWallet(b.charity) ? b.charity.toLowerCase() : a.wallet_address.toLowerCase();
    if (!wallets.includes(charityWallet)) return c.json({ error: "That wallet isn't one of yours" }, 400);
    const mine = await donations.countDocuments({ charity_application_id: a._id, charity_wallet: charityWallet, claim_gift_id: { $in: ids } });
    if (mine !== ids.length) return c.json({ error: "Some of those gifts aren't yours" }, 400);
    try {
      const r = await (cfg.submitClaim ?? submitSignedClaim)(charityWallet, ids.map((x: string) => BigInt(x)), b.to, BigInt(b.deadline), b.signature);
      await donations.updateMany({ charity_application_id: a._id, claim_gift_id: { $in: ids } }, { $set: { claim_state: "claimed", claim_settled_at: new Date(), claim_tx_hash: r.tx_hash } });
      const got = (Number(r.to_charity_raw) / 1e6).toFixed(2);
      await alertCharity(db, p, a._id, {
        kind: "usdc_claimed", title: `Claimed: $${got} USDC`,
        body: `$${got} USDC was claimed to your wallet ${b.to} (platform fee $${(Number(r.fee_raw) / 1e6).toFixed(2)}). Transaction: https://arbiscan.io/tx/${r.tx_hash}`,
        link: "/dashboard", dedupe: `usdc_claimed:${r.tx_hash}`,
      }).catch((e) => console.error("claim alert:", e?.message ?? e));
      return c.json(r);
    } catch (e: any) {
      const msg = String(e?.shortMessage ?? e?.message ?? e);
      console.error(`usdc claim ${a._id}:`, msg);
      const known = /BadSignature|Expired|NotWaiting|NotYourGift|Sanctioned/.exec(msg)?.[0];
      const text: Record<string, string> = {
        BadSignature: "That signature doesn't match your wallet. Sign again with your verified wallet.",
        Expired: "That signature has expired. Sign again.",
        NotWaiting: "One of those gifts has already been claimed. Refresh and try again.",
        NotYourGift: "Some of those gifts aren't yours.",
        Sanctioned: "This wallet is on a sanctions list, so the claim can't be made.",
      };
      return c.json({ error: known ? text[known] : "The claim couldn't be sent. Please try again." }, known ? 400 : 502);
    }
  });
  app.put("/applications/:id/btc-vault", signedIn, async (c) => {
    const a = await ownApproved(c);
    if (!a) return c.json({ error: "Only an approved charity can set up a Bitcoin vault." }, 404);
    if (!vaultOn()) return c.json({ error: "Bitcoin vaults aren't available yet." }, 503);
    const b = await body(c);
    if (!isVaultXpub(b.xpub) || !/^[0-9a-f]{8}$/.test(String(b.fingerprint ?? ""))) return c.json({ error: "That vault key isn't valid." }, 400);
    // Once a donation address has been handed out, the key is fixed: coins there can only be claimed with it.
    if (a.btc_vault?.xpub && a.btc_vault.xpub !== b.xpub && await db.collection(p + "btc_orders").findOne({ charity_application_id: a._id, mode: "vault" } as any)) {
      return c.json({ error: "Your vault already has donation addresses, so its key can't be replaced." }, 409);
    }
    // Setup can send the key's first locked (Face ID) copy along, so the vault never goes live without it.
    let locked = null as ReturnType<typeof lockedKeyOf>;
    if (b.key !== undefined && !(locked = lockedKeyOf(b.key))) return c.json({ error: "That locked key isn't valid." }, 400);
    const first = locked ? [{ ...locked, user_id: a.user_id, created_at: new Date() }] : [];
    if (a.btc_vault?.xpub === b.xpub) {
      if (locked) await apps.updateOne({ _id: a._id, "btc_vault.xpub": b.xpub, "btc_vault.keys.id": { $ne: locked.id } }, { $push: { "btc_vault.keys": first[0] } } as any);
      return c.json({ ok: true });
    }
    // A new key: locked copies and backup people of the old one no longer apply.
    await apps.updateOne({ _id: a._id }, { $set: { btc_vault: { xpub: b.xpub, fingerprint: b.fingerprint, set_at: new Date(), keys: first, members: [] }, updated_at: new Date() } });
    await db.collection(p + "vault_invites").deleteMany({ application_id: a._id, accepted_at: null } as any);
    return c.json({ ok: true });
  });
  app.get("/applications/:id/btc-vault", signedIn, async (c) => {
    const v: any = (await viewableApp(c)) ?? (await vaultAccess(db, p, c.req.param("id"), c.get("user")!._id))?.app;
    const a: any = v?.status === "approved" ? v : null;
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (!vaultOn()) return c.json({ enabled: false, set_up: !!a.btc_vault?.xpub });
    return c.json(await vaultStatus(db, p, a, cfg.vaultLookup, cfg.vaultTip));
  });
  const claimLimit = limiter(20, 60 * 60_000);
  mountVaultKeys(app, { db, prefix: p, signedIn, body, vaultOn, limit: limiter(30, 15 * 60_000) });
  app.post("/applications/:id/btc-vault/claim", signedIn, async (c) => {
    const a = (await vaultAccess(db, p, c.req.param("id"), c.get("user")!._id))?.app;
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (!claimLimit(`claim:${a._id}`)) return c.json({ error: "Too many claims. Try again later." }, 429);
    if (!vaultOn()) return c.json({ error: "Bitcoin vaults aren't available right now." }, 503);
    const r: any = await claimVault(db, p, a, await body(c), cfg.vaultLookup, cfg.vaultBroadcast, cfg.vaultPrecheck);
    if (r.error) return c.json({ error: r.error }, r.status);
    return c.json(r);
  });

  // ---- alerts (the signed-in charity owner's)
  app.get("/alerts", signedIn, async (c) => {
    const uid = c.get("user")!._id;
    const col = db.collection<any>(p + "alerts");
    const [rows, unread] = await Promise.all([
      col.find({ user_id: uid }).sort({ created_at: -1 }).limit(50).toArray(),
      col.countDocuments({ user_id: uid, read_at: null }),
    ]);
    return c.json({ unread, email_enabled: emailEnabled(), alerts: rows.map((r) => ({ id: r._id, kind: r.kind, title: r.title, body: r.body, link: r.link, application_id: r.application_id, created_at: r.created_at, read: !!r.read_at })) });
  });
  app.post("/alerts/read", signedIn, async (c) => {
    const b = await body(c);
    const filter: any = { user_id: c.get("user")!._id, read_at: null };
    if (Array.isArray(b.ids)) filter._id = { $in: b.ids.slice(0, 100).map((x: unknown) => str(x, 64)) };
    const r = await db.collection<any>(p + "alerts").updateMany(filter, { $set: { read_at: new Date() } });
    return c.json({ ok: true, marked: r.modifiedCount });
  });
  app.put("/applications/:id/alert-email", signedIn, async (c) => {
    const a = await apps.findOne({ _id: c.req.param("id"), user_id: c.get("user")!._id });
    if (!a) return c.json({ error: "Application not found" }, 404);
    const on = (await body(c)).email;
    if (typeof on !== "boolean") return c.json({ error: "email must be true or false" }, 400);
    await apps.updateOne({ _id: a._id }, { $set: { alert_email: on, updated_at: new Date() } });
    return c.json({ ok: true, alert_email: on });
  });

  // ---- admin
  app.get("/admin/applications", adminOnly, async (c) => {
    const rows = await apps.find({}).sort({ created_at: -1 }).limit(1000).toArray();
    return c.json(rows.map(out));
  });

  app.get("/admin/applications/:id", adminOnly, async (c) => {
    const a = await apps.findOne({ _id: c.req.param("id") });
    return a ? c.json(out(a)) : c.json({ error: "Application not found" }, 404);
  });

  // A charity's alerts, as it sees them, for the desk's "see it as the charity sees it" (read-only: nothing is marked read).
  app.get("/admin/applications/:id/alerts", adminOnly, async (c) => {
    const rows = await db.collection<any>(p + "alerts").find({ application_id: c.req.param("id") }).sort({ created_at: -1 }).limit(100).toArray();
    return c.json({
      unread: rows.filter((r) => !r.read_at).length, email_enabled: emailEnabled(),
      alerts: rows.map((r) => ({ id: r._id, kind: r.kind, title: r.title, body: r.body, link: r.link, application_id: r.application_id, created_at: r.created_at, read: !!r.read_at })),
    });
  });

  // The review desk's figures. "Claimed this month" is USDC the charities claimed since the 1st (UTC); fees are what
  // those claims paid the platform, as CharityClaims' Claimed events record them (claimFees.ts).
  app.get("/admin/overview", adminOnly, async (c) => {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const usdc = { status: "confirmed", token_address: { $in: USDC_ADDRESSES } };
    const sum = async (match: object, field = "$amount") => (await donations.aggregate([{ $match: match }, { $group: { _id: null, t: { $sum: field } } }]).toArray())[0]?.t ?? 0;
    const [inReview, listed, walletChanges, waiting, claimedMonth, btcOpen, feesMonth, feesAll] = await Promise.all([
      apps.countDocuments({ status: { $in: ["pending", "under_review"] } }),
      apps.countDocuments({ status: "approved" }),
      apps.countDocuments({ pending_wallet: { $exists: true } }),
      sum({ ...usdc, claim_state: "waiting" }),
      sum({ ...usdc, claim_state: "claimed", claim_settled_at: { $gte: monthStart } }),
      db.collection(p + "btc_orders").countDocuments({ $or: [{ status: { $in: ["in_progress", "confirmed"] } }, { status: "awaiting_payment", btc_received_sats: { $gt: 0 } }] } as any),
      sum({ claim_fee: { $gt: 0 }, claim_at: { $gte: monthStart } }, "$claim_fee"),
      sum({ claim_fee: { $gt: 0 } }, "$claim_fee"),
    ]);
    return c.json({ in_review: inReview, listed, wallet_changes: walletChanges, usdc_waiting: waiting, usdc_claimed_month: claimedMonth, btc_open: btcOpen, fees_month: feesMonth, fees_all_time: feesAll });
  });

  const names = async (ids: string[]) => {
    const rows = await apps.find({ _id: { $in: [...new Set(ids.filter(Boolean))] } }, { projection: { organization_name: 1 } }).toArray();
    return new Map(rows.map((r: any) => [r._id, r.organization_name as string]));
  };

  // The latest gifts, every asset, newest first.
  app.get("/admin/donations", adminOnly, async (c) => {
    const rows = await donations.find({}).sort({ created_at: -1 }).limit(Math.min(Number(c.req.query("limit")) || 200, 500)).toArray();
    const n = await names(rows.map((r: any) => r.charity_application_id));
    return c.json(rows.map((r: any) => ({
      id: r._id, created_at: r.created_at, symbol: r.symbol, amount: r.amount, status: r.status, claim_state: r.claim_state ?? null,
      charity_application_id: r.charity_application_id, charity_name: n.get(r.charity_application_id) ?? null,
      from_address: r.from_address ?? null, tx_hash: r.tx_hash ?? null, claim_fee: r.claim_fee ?? null, claim_tx_hash: r.claim_tx_hash ?? null,
    })));
  });

  // The latest Bitcoin gifts and where each one is.
  app.get("/admin/btc-orders", adminOnly, async (c) => {
    const rows = await db.collection<any>(p + "btc_orders").find({ _id: { $not: /^dormant_/ } } as any).sort({ created_at: -1 }).limit(Math.min(Number(c.req.query("limit")) || 200, 500)).toArray();
    const n = await names(rows.map((r: any) => r.charity_application_id));
    return c.json(rows.map((r: any) => ({
      id: r._id, created_at: r.created_at, status: r.status, mode: r.mode ?? "swap", btc: typeof r.sats === "number" ? r.sats / 1e8 : null, btc_received_sats: r.btc_received_sats ?? null,
      deposit_address: r.deposit_address ?? null, btc_txid: r.btc_txid ?? null, refund_address: r.refund_address ?? null,
      charity_application_id: r.charity_application_id, charity_name: n.get(r.charity_application_id) ?? r.charity_name ?? null,
    })));
  });

  // Checks for up to 50 applications at once, for the review list.
  app.get("/admin/checks", adminOnly, async (c) => {
    const ids = (c.req.query("ids") ?? "").split(",").filter(Boolean).slice(0, 50);
    const rows = await apps.find({ _id: { $in: ids } }).toArray();
    const outRows = await Promise.all(rows.map(async (a: any) => {
      const r = await checksFor(a);
      return { id: a._id, checks: r.checks, verification: r.verification, pending_wallet: a.pending_wallet?.address ?? null, approval_override: a.approval_override ?? null };
    }));
    return c.json(outRows);
  });

  // Church route: an officer signs the church statement (its text: churchStatementItems in src/lib/routes.ts). Signing again renews it.
  app.post("/applications/:id/church-statement", signedIn, async (c) => {
    if (!cfg.churchRoute) return c.json({ error: "The church route isn't open yet." }, 409);
    const a: any = await ownApp(c);
    if (!a) return c.json({ error: "Application not found" }, 404);
    if (routeOf(a) !== "church") return c.json({ error: "This application isn't on the church route." }, 409);
    const r = churchStatement(await body(c), ip(c));
    if ("error" in r) return c.json({ error: r.error }, 400);
    await apps.updateOne({ _id: a._id }, { $set: { "church.statement": r.value, updated_at: new Date() } });
    return c.json({ ok: true, version: CHURCH_STATEMENT_VERSION });
  });

  // What a reviewer checks for a route: a group exemption inclusion, a sponsorship agreement, or the church review
  // (each of the IRS's characteristics of a church, marked yes or no, with the conclusion and counsel's sign-off).
  app.get("/admin/church-criteria", adminOnly, (c) => c.json({ criteria: CHURCH_CRITERIA }));
  app.post("/admin/applications/:id/route-review", adminOnly, async (c) => {
    const a: any = await apps.findOne({ _id: c.req.param("id") });
    if (!a) return c.json({ error: "Application not found" }, 404);
    const r = routeReview(a, await body(c), c.get("user")!._id);
    if ("error" in r) return c.json({ error: r.error }, 400);
    await apps.updateOne({ _id: a._id }, { $set: { [`route_review.${r.kind}`]: r.value, updated_at: new Date() } });
    return c.json({ ok: true, review: r.value });
  });

  app.post("/admin/applications/:id/status", adminOnly, async (c) => {
    const b = await body(c);
    const status = b.status;
    if (!(STATUSES as readonly string[]).includes(status)) return c.json({ error: "Unknown status" }, 400);
    const id = c.req.param("id");
    const current: any = await apps.findOne({ _id: id });
    if (!current) return c.json({ error: "Application not found" }, 404);
    let override: any = null;
    let routeExpires: Date | null = null;
    if (status === "approved") {
      if (routeOf(current) === "church") {
        if (!cfg.churchRoute) return c.json({ error: "The church route isn't open yet, so church applications can't be approved." }, 409);
        routeExpires = churchStatus(current).expiresAt;
      }
      const { blockers: bl, checks } = await checksFor(current);
      if (bl.required.length) return c.json({ error: `Can't approve yet: ${bl.required.map((x) => x.label.toLowerCase()).join("; ")}.`, blockers: bl }, 409);
      if (bl.review.length) {
        const reason = str(b.override_reason, 2000);
        if (reason.length < 20) return c.json({ error: `Needs review: ${bl.review.map((x) => x.label.toLowerCase()).join("; ")}. To approve anyway, give the reason (for example, the charity-register link you checked).`, blockers: bl }, 409);
        override = { reason, by: c.get("user")!._id, at: new Date(), checks: bl.review.map((x) => ({ key: x.key, detail: x.detail ?? null })) };
      }
      void checks;
    }
    const set: any = { status, updated_at: new Date(), reviewed_by: c.get("user")!._id };
    if (override) set.approval_override = override;
    if (routeExpires) set.route_expires_at = routeExpires;
    if (typeof b.admin_notes === "string") set.admin_notes = str(b.admin_notes, 2000);
    await apps.updateOne({ _id: id }, { $set: set });
    // Bitcoin donations pay out on Base only to charities verified there; keep that list in step with approvals.
    const a = await apps.findOne({ _id: id });
    void setCharityBase(a.wallet_address, status === "approved").catch((e: any) => console.error(`setCharity ${id}:`, e?.message ?? e));
    // Tell the charity (on its dashboard, and by email when email is on).
    if (status !== current.status && (status === "approved" || status === "rejected")) {
      const reason = typeof b.admin_notes === "string" ? str(b.admin_notes, 2000) : "";
      await alertCharity(db, p, id, status === "approved"
        ? { kind: "application_approved", title: `${a.organization_name} is approved and listed`, body: "Your charity is now listed on crypto4ac.com and can receive gifts in USDC, C4C and Bitcoin.", link: "https://crypto4ac.com/dashboard", dedupe: `approved:${id}:${Date.now()}` }
        : { kind: "application_rejected", title: `${a.organization_name} wasn't approved`, body: reason ? `Our reviewer's reason: ${reason}` : "Our reviewer couldn't approve the application. Reply to this email to ask why.", link: "https://crypto4ac.com/dashboard", dedupe: `rejected:${id}:${Date.now()}` },
      ).catch((e: any) => console.error(`alert ${id}:`, e?.message ?? e));
    }
    return c.json({ ok: true });
  });

  // Approve or refuse a charity's new payout wallet. The old wallet is kept in wallet_history; its waiting gifts stay
  // claimable by it. Bitcoin payouts on Base follow the new wallet.
  app.post("/admin/applications/:id/wallet-change", adminOnly, async (c) => {
    const b = await body(c);
    const id = c.req.param("id");
    const a: any = await apps.findOne({ _id: id });
    if (!a?.pending_wallet) return c.json({ error: "No wallet change is waiting." }, 404);
    const reason = str(b.reason, 2000);
    if (!b.approve) {
      await apps.updateOne({ _id: id }, { $unset: { pending_wallet: "" }, $push: { wallet_change_refusals: { address: a.pending_wallet.address, reason, by: c.get("user")!._id, at: new Date() } } as any });
      await alertCharity(db, p, id, { kind: "wallet_change_refused", title: "Your payout wallet change wasn't made", body: `Your payout wallet stays ${a.wallet_address}.${reason ? ` Reviewer's note: ${reason}` : ""}`, link: "https://crypto4ac.com/dashboard/wallet", dedupe: `wallet-refused:${id}:${Date.now()}` }).catch(() => null);
      return c.json({ ok: true, changed: false });
    }
    const next = a.pending_wallet.address;
    if (cfg.verifyApi) {
      const r = await cfg.verifyApi.walletProof(id, next, a.pending_wallet.nonce, a.pending_wallet.signature);
      if (!r.verified) return c.json({ error: `The new wallet's proof couldn't be recorded: ${r.error ?? "unknown error"}` }, 502);
    }
    await apps.updateOne({ _id: id }, {
      $set: { wallet_address: next, updated_at: new Date() },
      $unset: { pending_wallet: "" },
      $push: { wallet_history: { from: a.wallet_address.toLowerCase(), to: next, at: new Date(), by: c.get("user")!._id, reason } } as any,
    });
    if (a.status === "approved") {
      void setCharityBase(a.wallet_address, false).catch((e: any) => console.error(`unsetCharity ${id}:`, e?.message ?? e));
      void setCharityBase(next, true).catch((e: any) => console.error(`setCharity ${id}:`, e?.message ?? e));
    }
    await alertCharity(db, p, id, { kind: "wallet_change_approved", title: "Your payout wallet changed", body: `Gifts now go to ${next}. Gifts already waiting stay claimable by the wallet they were given to.`, link: "https://crypto4ac.com/dashboard/wallet", dedupe: `wallet-approved:${id}:${Date.now()}` }).catch(() => null);
    return c.json({ ok: true, changed: true, wallet_address: next });
  });


  // ---- donors
  async function donorTotals(userId: string) {
    const rows = await donations.aggregate([
      { $match: { donor_user_id: userId, status: "confirmed" } },
      { $group: { _id: "$token_address", total: { $sum: "$amount" } } },
    ]).toArray();
    const by_token: Record<string, number> = {};
    for (const r of rows) by_token[r._id] = r.total;
    return { total_donated: rows.reduce((s, r) => s + r.total, 0), donated_by_token: by_token };
  }

  app.get("/donor/profile", signedIn, async (c) => {
    const p = await donors.findOne({ user_id: c.get("user")!._id });
    return c.json(p ? { ...out(p), ...(await donorTotals(p.user_id)) } : null);
  });

  app.post("/donor/profile", signedIn, async (c) => {
    const u = c.get("user")!;
    const b = await body(c);
    const wallet = str(b.wallet_address, 42);
    if (wallet && !isWallet(wallet)) return c.json({ error: "Wallet must be a 0x address" }, 400);
    const cats = Array.isArray(b.preferred_categories) ? b.preferred_categories.filter((x: unknown) => (CATEGORIES as readonly string[]).includes(x as string)) : [];
    const now = new Date();
    try {
      await donors.insertOne({ _id: randomUUID(), user_id: u._id, display_name: str(b.display_name, 100) || u.contact_name || null, wallet_address: wallet ? wallet.toLowerCase() : null, preferred_categories: cats, onboarding_completed: true, created_at: now, updated_at: now });
    } catch (e: any) {
      if (e?.code === 11000) return c.json({ error: "You already have a donor profile" }, 409);
      throw e;
    }
    return c.json({ ok: true });
  });

  // ---- donations
  app.get("/donations/mine", signedIn, async (c) => {
    const rows = await donations.find({ donor_user_id: c.get("user")!._id }).sort({ created_at: -1 }).limit(200).toArray();
    await syncGiftStates(db, rows, p + "donations").catch((e) => console.error("gift states:", e?.message ?? e));
    return c.json(rows.map(out));
  });

  app.post("/donations", signedIn, async (c) => {
    const b = await body(c);
    const tx = str(b.tx_hash, 66).toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(tx)) return c.json({ error: "tx_hash is not a transaction hash" }, 400);
    // New gifts are on Arbitrum One only (USDC into CharityClaims, or C4C).
    const asset = LIVE_ASSETS.find((a) => a.address === str(b.token_address, 42).toLowerCase());
    if (!asset) return c.json({ error: "Unsupported token" }, 400);
    if (!/^[1-9][0-9]{0,77}$/.test(String(b.amount_raw ?? ""))) return c.json({ error: "amount_raw must be a positive integer string" }, 400);
    if (!isWallet(b.from_address)) return c.json({ error: "from_address must be a 0x address" }, 400);
    // The charity's wallet comes from its approved application, never from the request.
    const charity = await apps.findOne({ _id: str(b.charity_application_id, 64), status: "approved" });
    if (!charity) return c.json({ error: "That charity isn't accepting donations" }, 400);
    const amountRaw = BigInt(b.amount_raw);
    const doc = {
      _id: randomUUID(), donor_user_id: c.get("user")!._id, charity_application_id: charity._id,
      charity_wallet: charity.wallet_address.toLowerCase(), from_address: b.from_address.toLowerCase(),
      token_address: asset.address, symbol: asset.symbol, chain_id: asset.chain_id,
      amount: Number(amountRaw) / 10 ** asset.decimals, amount_raw: amountRaw.toString(), tx_hash: tx,
      status: "pending", created_at: new Date(), confirmed_at: null, block_number: null,
    };
    try {
      await donations.insertOne(doc);
    } catch (e: any) {
      if (e?.code === 11000) return c.json({ error: "That transaction is already recorded" }, 409);
      throw e;
    }
    // Check the chain in the background: a just-sent transaction needs a few blocks.
    void verify(db, doc._id, 20).catch((e) => console.error(`verify ${tx}:`, e?.message ?? e));
    return c.json({ id: doc._id, status: "pending" });
  });

  // ---- Bitcoin donations (BOB Gateway -> USDC on Base -> BtcDonationRouter split)
  const BTC_PAY_WINDOW_MS = 10 * 60_000;
  const relayStage = (o: any) => {
    if (o.mode !== "relay") return null;
    if (o.relay_state === "registered") return "converting";
    if (o.relay_state === "signed") return "forwarding";
    if (o.relay_state !== "waiting") return null;
    if (!o.btc_received_sats) return "waiting_payment";
    if (o.relay_short) return "below_minimum";
    return o.btc_confirmed ? "forwarding" : "confirming";
  };
  const btcOut = (o: any) => {
    const po: unknown = o.payout;
    const pay = isPayout(po) ? PAYOUTS[po] : PAYOUTS.usdc;
    const vault = o.mode === "vault";
    const expectedRaw = o.expected_out_raw ?? o.expected_usdc_raw;
    return {
    id: o._id, status: o.status, deposit_address: o.deposit_address, sats: o.sats, btc: o.sats / 1e8,
    mode: vault ? "vault" : o.mode === "relay" ? "relay" : "direct", relay_stage: relayStage(o),
    payout: vault ? "btc" : pay === PAYOUTS.cbbtc ? "cbbtc" : "usdc", payout_symbol: vault ? "BTC" : pay.symbol,
    expected_out: expectedRaw != null ? Number(expectedRaw) / 10 ** pay.decimals : null,
    delivered_out: o.delivered_raw ? Number(o.delivered_raw) / 10 ** pay.decimals : null,
    forward_sats: o.forward_sats ?? null, relay_fee_sats: o.relay_fee_sats ?? null,
    relay_refund_txid: o.relay_refund_txid ?? null, relay_refund_sats: o.relay_refund_sats ?? null, relay_note: o.relay_note ?? null,
    charity_application_id: o.charity_application_id, refund_address: o.refund_address, btc_txid: o.btc_txid ?? null,
    delivered_tx: o.delivered_tx ?? null, flush_tx: o.flush_tx ?? null, created_at: o.created_at,
    btc_received_sats: o.btc_received_sats ?? null, charity_name: o.charity_name ?? null,
    btc_seen_at: o.btc_seen_at ?? null, gateway_order_id: o.gateway_order_id ?? null,
    // BOB Gateway stops accepting payment to an order's address 10–11 minutes after it is created (measured 12-04).
    // A relay address has no deadline.
    pay_by: o.mode === "relay" || vault ? null : new Date(new Date(o.created_at).getTime() + BTC_PAY_WINDOW_MS).toISOString(),
    };
  };
  const relayOn = () => (cfg.relayEnabled ?? relayEnabled)();
  const findLimit = limiter(30, 15 * 60_000);
  app.get("/btc/config", async (c) => c.json({
    enabled: btcEnabled(), min_sats: MIN_SATS, max_sats: MAX_SATS, fee_bps: 250,
    relay: relayOn(), relay_min_sats: RELAY_MIN_SATS, vault: vaultOn(), vault_min_sats: VAULT_MIN_SATS,
    exchange_buffer_sats: await (cfg.exchangeBufferSats ?? exchangeBufferSats)(),
  }));

  app.post("/btc/orders", async (c) => {
    if (!btcEnabled()) return c.json({ error: "Bitcoin donations aren't available yet" }, 503);
    if (!btcLimit(`btc:${ip(c)}`)) return c.json({ error: "Too many requests. Try again later." }, 429);
    const b = await body(c);
    const sats = Number(b.sats);
    const target: any = await apps.findOne({ _id: str(b.charity_application_id, 64), status: "approved" });
    // A charity that takes Bitcoin gets it in its own vault: any wallet, exchange or app, any amount, no deadline.
    if (target?.btc_payout === "btc" && target.btc_vault?.xpub) {
      if (!vaultOn()) return c.json({ error: "Bitcoin donations to this charity are briefly unavailable." }, 503);
      if (!Number.isInteger(sats) || sats < VAULT_MIN_SATS || sats > MAX_SATS) return c.json({ error: `Amount must be between ${VAULT_MIN_SATS / 1e8} and ${MAX_SATS / 1e8} BTC` }, 400);
      const refund = typeof b.refund_address === "string" && b.refund_address.trim() ? b.refund_address.trim() : null;
      if (refund && !isBtcAddress(refund)) return c.json({ error: "That doesn't look like a Bitcoin address" }, 400);
      const r = await createVaultOrder(db, p, { charity: target, sats, refundAddress: refund, userId: c.get("user")?._id ?? null });
      if ("error" in r) return c.json({ error: r.error }, 409);
      return c.json(btcOut(r.order));
    }
    // "exchange": the donor pays from an exchange or app, so they get a relay address with no deadline.
    const relay = b.source === "exchange" && relayOn();
    const min = relay ? RELAY_MIN_SATS : MIN_SATS;
    if (!Number.isInteger(sats) || sats < min || sats > MAX_SATS) return c.json({ error: `Amount must be between ${min / 1e8} and ${MAX_SATS / 1e8} BTC` }, 400);
    if (!isBtcAddress(b.refund_address)) return c.json({ error: "Enter a Bitcoin address of yours for refunds (bc1…, 1… or 3…)" }, 400);
    // The charity's wallet comes from its approved application, never from the request.
    const charity = await apps.findOne({ _id: str(b.charity_application_id, 64), status: "approved" });
    if (!charity) return c.json({ error: "That charity isn't accepting donations" }, 400);
    try {
      const make = relay ? (cfg.createRelayOrder ?? createRelayOrder) : (cfg.createBtcOrder ?? createBtcOrder);
      const r = await make(db, p, { charity, sats, refundAddress: b.refund_address, userId: c.get("user")?._id ?? null });
      if ("error" in r) return c.json({ error: r.error }, 409);
      return c.json(btcOut(r.order));
    } catch (e: any) {
      console.error("btc order:", e?.code ?? "", e?.message ?? e);
      const low = e?.code === "QUOTE_AMOUNT_TOO_LOW" || e?.code === "INSUFFICIENT_AMOUNT";
      return c.json({ error: low ? "That amount is below the current minimum for Bitcoin donations." : "Bitcoin donations are briefly unavailable. Please try again." }, low ? 400 : 502);
    }
  });

  // Find donations again after closing the page, by the donor's refund address only: it isn't on-chain until a
  // refund, so it is the donor's own key here. Deposit addresses and payment tx ids are public, so they can't be.
  app.get("/btc/orders", async (c) => {
    if (!findLimit(`find:${ip(c)}`)) return c.json({ error: "Too many lookups. Try again in a few minutes." }, 429);
    const q = str(c.req.query("find"), 100).trim();
    if (!isBtcAddress(q)) return c.json({ error: "Enter the Bitcoin refund address you gave for the donation" }, 400);
    const filter = { refund_address: q };
    const rows = await db.collection<any>(p + "btc_orders").find(filter as any).sort({ created_at: -1 }).limit(10).toArray();
    const names = new Map((await apps.find({ _id: { $in: rows.map((r) => r.charity_application_id) } }, { projection: { organization_name: 1 } }).toArray()).map((a: any) => [a._id, a.organization_name]));
    return c.json(rows.map((r) => btcOut({ ...r, charity_name: names.get(r.charity_application_id) ?? null })));
  });

  app.get("/btc/orders/:id", async (c) => {
    const orders = db.collection<any>(p + "btc_orders");
    const id = str(c.req.param("id"), 64);
    let o = await orders.findOne({ _id: id });
    if (!o) return c.json({ error: "Not found" }, 404);
    // Re-check with Gateway at most every 15 seconds per order.
    if (btcEnabled() && Date.now() - new Date(o.updated_at).getTime() > 15_000) {
      o = (await (cfg.refreshBtcOrder ?? refreshBtcOrder)(db, p, id).catch((e: any) => { console.error(`btc refresh ${id}:`, e?.message ?? e); return null; })) ?? o;
    }
    const charity = await apps.findOne({ _id: o.charity_application_id }, { projection: { organization_name: 1 } });
    return c.json(btcOut({ ...o, charity_name: charity?.organization_name ?? null }));
  });

  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: "Something went wrong" }, 500);
  });
  return app;
}
