// Client for c4c-api, our own backend, served from the same origin at /api (see server/).
// The session lives in an httpOnly cookie, so nothing here stores or sees a token.
import type { VaultStatus } from "@/lib/btcVault";
import type { LockedKey } from "@/lib/vaultKeyLock";

/** A vault's locked keys and backup people, as the signed-in person may see them. */
export interface VaultKeys {
  owner: boolean;
  mine: (LockedKey & { created_at: string })[];
  all?: { id: string; label: string; user_id: string; created_at: string }[];
  members?: { user_id: string; name: string; email: string | null; account: { email: string | null; wallet: string | null; name: string | null } | null; email_matches: boolean; status: "pending" | "confirmed"; joined_at: string; confirmed_at: string | null }[];
  invites?: { id: string; name: string; email: string | null; created_at: string; expires_at: string }[];
}

const BASE = (import.meta.env.VITE_C4C_API_URL as string | undefined)?.replace(/\/+$/, "") || "/api";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? `The server answered ${res.status}`, res.status);
  return data as T;
}

export interface AppUser {
  id: string;
  /** Null for an account that signs in with a wallet only. */
  email: string | null;
  /** Wallets that sign in to this account (thirdweb), lowercase. */
  wallets: string[];
  user_metadata: { contact_name?: string };
  roles: string[];
  /** Where the account link goes: "/admin", "/dashboard", "/donor-dashboard", or null for a new account. */
  home: string | null;
}

export type Category = "education" | "health" | "environment" | "humanitarian" | "animals" | "arts_culture" | "community" | "religious" | "other";
/** How a US charity is approved (server/src/charityRoutes.ts). */
export type Route = "irs_listed" | "group_exemption" | "church" | "fiscal_sponsor";
export type ChurchKind = "church" | "integrated_auxiliary" | "convention";
export interface RouteDetails {
  route?: Route;
  group_exemption?: { gen: string; central_ein: string; central_name: string } | null;
  fiscal_sponsor?: { sponsor_name: string; sponsor_ein: string } | null;
  church?: { kind: ChurchKind; worship_address: string | null; service_schedule: string | null; affiliated_church: string | null; statement?: { version: string; name: string; title: string; at: string } | null } | null;
}
/** What donors see about how a charity was verified. */
export interface VerifiedBy { route: Route; label: string; expires_at?: string | null; /** irs_listed only: what the listing rests on. */ basis?: "irs" | "register" | "review" }
export type ApplicationStatus = "pending" | "under_review" | "approved" | "rejected";

export interface CharityApplication extends RouteDetails {
  id: string;
  user_id: string;
  organization_name: string;
  registration_number: string;
  tax_id: string | null;
  website: string | null;
  category: Category;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state_province: string | null;
  postal_code: string;
  country: string;
  wallet_address: string;
  preferred_fiat_currency: string | null;
  mission_statement: string;
  annual_budget: string | null;
  how_heard_about_us: string | null;
  /** How Bitcoin donations reach the charity: USDC or cbBTC on Base. Unset means USDC. */
  btc_payout?: BtcPayout;
  status: ApplicationStatus;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}
export type ApplicationInput = Omit<CharityApplication, "id" | "user_id" | "status" | "admin_notes" | "created_at" | "updated_at" | "registration_number" | "tax_id"> & { registration_number?: string; tax_id?: string | null; agreement_version?: string };

export type BtcPayout = "usdc" | "cbbtc" | "btc";

export interface PublicCharity {
  id: string;
  organization_name: string;
  category: Category;
  mission_statement: string;
  wallet_address: string;
  website: string | null;
  btc_payout?: BtcPayout;
  /** The charity takes Bitcoin into its own vault. */
  btc_vault?: boolean;
  verified_by?: VerifiedBy;
}

export interface DonorProfile {
  id: string;
  user_id: string;
  display_name: string | null;
  wallet_address: string | null;
  preferred_categories: string[];
  onboarding_completed: boolean;
  total_donated: number;
  donated_by_token: Record<string, number>;
  created_at: string;
}

export const api = {
  me: () => call<{ user: AppUser | null }>("GET", "/auth/me"),
  walletMessage: (address: string) => call<{ nonce: string; message: string }>("POST", "/auth/wallet/message", { address }),
  walletAuth: (b: { address: string; nonce: string; signature: string; link?: boolean }) => call<{ user: AppUser }>("POST", "/auth/wallet", b),
  signUp: (email: string, password: string, contact_name: string) => call<{ user: AppUser }>("POST", "/auth/signup", { email, password, contact_name }),
  signIn: (email: string, password: string) => call<{ user: AppUser }>("POST", "/auth/signin", { email, password }),
  signOut: () => call<{ ok: true }>("POST", "/auth/signout", {}),

  /** withTests: also our own "(internal test)" listings, which public lists leave out. */
  charities: (limit?: number, withTests = false) => {
    const q = [limit ? `limit=${limit}` : "", withTests ? "include=tests" : ""].filter(Boolean).join("&");
    return call<PublicCharity[]>("GET", `/charities${q ? `?${q}` : ""}`);
  },
  applyOptions: () => call<{ church_route_open: boolean }>("GET", "/apply-options"),
  churchStatement: (id: string, b: { version: string; agree: boolean; name: string; title: string }) => call<{ ok: true; version: string }>("POST", `/applications/${encodeURIComponent(id)}/church-statement`, b),
  adminChurchCriteria: () => call<{ criteria: ChurchCriterion[] }>("GET", "/admin/church-criteria"),
  adminRouteReview: (id: string, b: Record<string, unknown>) => call<{ ok: true }>("POST", `/admin/applications/${encodeURIComponent(id)}/route-review`, b),
  stats: () => call<{ charities: number; donations_confirmed: number; granted_usd: number }>("GET", "/stats"),
  received: (wallet: string) => call<{ byToken: Record<string, number>; count: number }>("GET", `/charities/received?wallet=${encodeURIComponent(wallet)}`),

  myApplications: () => call<CharityApplication[]>("GET", "/applications/mine"),
  application: (id: string) => call<CharityApplication>("GET", `/applications/${encodeURIComponent(id)}`),
  apply: (input: ApplicationInput) => call<{ id: string }>("POST", "/applications", input),
  updateApplication: (id: string, input: ApplicationInput) => call<{ ok: true }>("PATCH", `/applications/${encodeURIComponent(id)}`, input),
  usdcGifts: (id: string) => call<UsdcGifts>("GET", `/applications/${encodeURIComponent(id)}/usdc-gifts`),
  claimUsdc: (id: string, b: { ids: string[]; to: string; deadline: string; signature: string; charity?: string }) =>
    call<{ tx_hash: string; to_charity_raw: string; fee_raw: string }>("POST", `/applications/${encodeURIComponent(id)}/usdc-gifts/claim`, b),
  vaultStatus: (id: string) => call<VaultStatus>("GET", `/applications/${encodeURIComponent(id)}/btc-vault`),
  setVault: (id: string, k: { xpub: string; fingerprint: string; key?: LockedKey }) => call<{ ok: true }>("PUT", `/applications/${encodeURIComponent(id)}/btc-vault`, k),
  vaultKeys: (id: string) => call<VaultKeys>("GET", `/applications/${encodeURIComponent(id)}/btc-vault/keys`),
  addVaultKey: (id: string, k: LockedKey) => call<{ ok: true }>("POST", `/applications/${encodeURIComponent(id)}/btc-vault/keys`, k),
  removeVaultKey: (id: string, keyId: string) => call<{ ok: true }>("DELETE", `/applications/${encodeURIComponent(id)}/btc-vault/keys/${encodeURIComponent(keyId)}`),
  inviteVaultMember: (id: string, b: { name: string; email?: string; iv: string; ct: string }) => call<{ id: string; expires_at: string }>("POST", `/applications/${encodeURIComponent(id)}/btc-vault/invites`, b),
  cancelVaultInvite: (id: string, inviteId: string) => call<{ ok: true }>("DELETE", `/applications/${encodeURIComponent(id)}/btc-vault/invites/${encodeURIComponent(inviteId)}`),
  confirmVaultMember: (id: string, userId: string) => call<{ ok: true }>("POST", `/applications/${encodeURIComponent(id)}/btc-vault/members/${encodeURIComponent(userId)}/confirm`, {}),
  removeVaultMember: (id: string, userId: string) => call<{ ok: true }>("DELETE", `/applications/${encodeURIComponent(id)}/btc-vault/members/${encodeURIComponent(userId)}`),
  vaultInvite: (inviteId: string) => call<{ organization_name: string; name: string; xpub: string; iv: string; ct: string; expires_at: string }>("GET", `/vault-invites/${encodeURIComponent(inviteId)}`),
  acceptVaultInvite: (inviteId: string, key: LockedKey) => call<{ ok: true; organization_name: string; status: string }>("POST", `/vault-invites/${encodeURIComponent(inviteId)}/accept`, { key }),
  myVaults: () => call<{ vaults: { application_id: string; organization_name: string; status: "pending" | "confirmed" }[] }>("GET", "/my-vaults"),
  claimVault: (id: string, body: unknown) => call<{ txid: string; total_sats: number; platform_fee_sats: number; miner_fee_sats: number }>("POST", `/applications/${encodeURIComponent(id)}/btc-vault/claim`, body),
  alerts: () => call<{ unread: number; email_enabled: boolean; alerts: CharityAlert[] }>("GET", "/alerts"),
  readAlerts: (ids?: string[]) => call<{ ok: true }>("POST", "/alerts/read", ids ? { ids } : {}),
  setAlertEmail: (id: string, email: boolean) => call<{ ok: true; alert_email: boolean }>("PUT", `/applications/${encodeURIComponent(id)}/alert-email`, { email }),
  setBtcPayout: (id: string, payout: BtcPayout) => call<{ ok: true; btc_payout: BtcPayout }>("PUT", `/applications/${encodeURIComponent(id)}/btc-payout`, { payout }),

  adminApplications: () => call<CharityApplication[]>("GET", "/admin/applications"),
  adminApplication: (id: string) => call<AdminApplication>("GET", `/admin/applications/${encodeURIComponent(id)}`),
  adminOverview: () => call<AdminOverview>("GET", "/admin/overview"),
  adminAlerts: (id: string) => call<{ unread: number; email_enabled: boolean; alerts: CharityAlert[] }>("GET", `/admin/applications/${encodeURIComponent(id)}/alerts`),
  adminDonations: () => call<AdminDonation[]>("GET", "/admin/donations"),
  adminBtcOrders: () => call<AdminBtcOrder[]>("GET", "/admin/btc-orders"),
  setApplicationStatus: (id: string, status: ApplicationStatus, override_reason?: string, admin_notes?: string) =>
    call<{ ok: true }>("POST", `/admin/applications/${encodeURIComponent(id)}/status`, { status, override_reason, admin_notes }),
  adminChecks: (ids: string[]) => call<AdminChecks[]>("GET", `/admin/checks?ids=${ids.map(encodeURIComponent).join(",")}`),
  adminWalletChange: (id: string, approve: boolean, reason: string) =>
    call<{ ok: true; changed: boolean }>("POST", `/admin/applications/${encodeURIComponent(id)}/wallet-change`, { approve, reason }),
  applicationChecks: (id: string) => call<ApplicationChecks>("GET", `/applications/${encodeURIComponent(id)}/checks`),
  walletProof: (id: string, nonce: string, signature: string) =>
    call<{ verified: boolean }>("POST", `/applications/${encodeURIComponent(id)}/wallet-proof`, { nonce, signature }),
  kybToken: (id: string) => call<{ token: string; applicantId: string }>("POST", `/applications/${encodeURIComponent(id)}/kyb-token`, {}),
  requestWalletChange: (id: string, b: { wallet: string; nonce: string; signature: string }) =>
    call<{ ok: true; pending_wallet: string }>("POST", `/applications/${encodeURIComponent(id)}/wallet-change`, b),

  donorProfile: () => call<DonorProfile | null>("GET", "/donor/profile"),
  myDonations: () => call<MyDonation[]>("GET", "/donations/mine"),
  createDonorProfile: (p: { display_name?: string; wallet_address?: string; preferred_categories: string[] }) => call<{ ok: true }>("POST", "/donor/profile", p),

  recordDonation: (d: { charity_application_id: string; from_address: string; token_address: string; amount_raw: string; tx_hash: string }) =>
    call<{ id: string; status: string }>("POST", "/donations", d),
  btcConfig: () => call<BtcConfig>("GET", "/btc/config"),
  createBtcOrder: (d: { charity_application_id: string; sats: number; refund_address?: string; source: "wallet" | "exchange" }) => call<BtcOrder>("POST", "/btc/orders", d),
  btcOrder: (id: string) => call<BtcOrder>("GET", `/btc/orders/${encodeURIComponent(id)}`),
  findBtcOrders: (find: string) => call<BtcOrder[]>("GET", `/btc/orders?find=${encodeURIComponent(find)}`),
};

export interface CharityAlert {
  id: string;
  kind: "donation_received" | "vault_claimable" | "vault_claim_sent" | "vault_claim_reminder" | "usdc_claim_reminder" | "usdc_reclaim_warning" | "usdc_claimed" | "application_approved" | "application_rejected" | "wallet_change_approved" | "wallet_change_refused";
  title: string;
  body: string;
  link: string | null;
  application_id: string;
  created_at: string;
  read: boolean;
}

export interface BtcConfig {
  /** Charities can take Bitcoin into their own vault. */
  vault?: boolean;
  /** Smallest planned gift to a charity's vault. */
  vault_min_sats?: number;
  enabled: boolean;
  min_sats: number;
  max_sats: number;
  fee_bps: number;
  exchange_buffer_sats: number;
  /** Exchange donors get an address of ours with no deadline. */
  relay: boolean;
  relay_min_sats: number;
}

export interface BtcOrder {
  id: string;
  status: "awaiting_payment" | "in_progress" | "delivered" | "donated" | "refunded" | "failed";
  /** direct: the donor's wallet pays Gateway within 10 minutes. relay: an address of ours, any amount, no deadline. */
  mode: "direct" | "relay" | "vault";
  relay_stage: "waiting_payment" | "confirming" | "below_minimum" | "forwarding" | "converting" | null;
  payout: BtcPayout;
  payout_symbol: "USDC" | "cbBTC" | "BTC";
  deposit_address: string;
  sats: number;
  btc: number;
  expected_out: number | null;
  delivered_out: number | null;
  forward_sats: number | null;
  relay_fee_sats: number | null;
  relay_refund_txid: string | null;
  relay_refund_sats: number | null;
  relay_note: string | null;
  charity_application_id: string;
  refund_address: string;
  btc_txid: string | null;
  delivered_tx: string | null;
  flush_tx: string | null;
  created_at: string;
  btc_received_sats: number | null;
  charity_name: string | null;
  btc_seen_at: string | null;
  gateway_order_id: string | null;
  pay_by: string | null;
}

/** A USDC gift waiting in CharityClaims (or already settled), as the charity's dashboard shows it. */
export interface UsdcGift {
  id: string;
  gift_id: string;
  state: "waiting" | "claimed" | "reclaimed";
  amount: number;
  amount_raw: string;
  fee_bps: number | null;
  created_at: string;
  tx_hash: string;
  /** The wallet the gift was made to (only that wallet can claim it). */
  charity_wallet?: string;
}
/** The charity's fee terms on CharityClaims and its C4C lock (amounts are raw: 18 decimals for C4C). */
export interface ClaimTerms {
  fee_bps: number;
  discount_fee_bps: number;
  discount_min_locked: string;
  has_discount: boolean;
  nonce: string;
  locked: string;
  lock_end: number;
}
export interface UsdcGifts {
  enabled: boolean;
  contract?: string;
  chain_id?: number;
  wallet?: string;
  /** The platform submits signed claims and pays the gas. */
  gasless?: boolean;
  terms?: ClaimTerms | null;
  /** The current payout wallet first, then earlier ones. */
  wallets?: string[];
  terms_by_wallet?: Record<string, ClaimTerms | null>;
  gifts: UsdcGift[];
}

/** One of the signed-in donor's gifts, as /donations/mine returns it. */
export interface MyDonation {
  id: string;
  charity_application_id: string;
  from_address: string;
  token_address: string;
  symbol: string;
  chain_id: number;
  amount: number;
  amount_raw: string;
  tx_hash: string;
  status: "pending" | "confirmed" | "failed";
  created_at: string;
  confirmed_at: string | null;
  /** USDC gifts in CharityClaims: the gift's id there and whether the charity has claimed it. */
  claim_gift_id?: string;
  claim_state?: "waiting" | "claimed" | "reclaimed";
  claim_fee_bps?: number;
}

/** One check a charity must pass before approval (see server/src/charityChecks.ts). */
export interface CharityCheck {
  key: "wallet" | "kyb" | "irs" | "registry" | "name" | "email" | string;
  ok: boolean;
  /** required: can't be approved without it; review: a reviewer may approve anyway with a written reason; advice: shown only. */
  kind: "required" | "review" | "advice";
  label: string;
  detail?: string;
}
export interface ApplicationChecks { checks: CharityCheck[]; ready: boolean; pending_wallet: string | null }
/** An application as the review desk sees it: the record plus any wallet change and the decision trail. */
export interface ChurchCriterion { key: string; label: string; core: boolean }
export interface RouteReviews {
  group_inclusion?: { confirmed: boolean; note: string; at: string } | null;
  sponsor_agreement?: { confirmed: boolean; note: string; at: string } | null;
  church?: { criteria: Record<string, boolean>; meets: boolean; reasoning: string; counsel_ref: string; at: string; expires_at: string } | null;
}
export interface AdminApplication extends CharityApplication {
  route_review?: RouteReviews | null;
  route_expires_at?: string | null;
  pending_wallet?: { address: string; requested_at: string } | null;
  wallet_history?: { from: string; to: string; at: string; reason?: string }[];
  approval_override?: { reason: string; at: string } | null;
  agreement?: { version: string; at?: string } | null;
}
export interface AdminOverview { in_review: number; listed: number; wallet_changes: number; usdc_waiting: number; usdc_claimed_month: number; btc_open: number; fees_month: number; fees_all_time: number }
export interface AdminDonation {
  id: string; created_at: string; symbol: string; amount: number; status: string; claim_state: string | null;
  charity_application_id: string; charity_name: string | null; from_address: string | null; tx_hash: string | null; claim_fee?: number | null; claim_tx_hash?: string | null;
}
export interface AdminBtcOrder {
  id: string; created_at: string; status: string; mode: string; btc: number | null; btc_received_sats: number | null;
  deposit_address: string | null; btc_txid: string | null; refund_address: string | null; charity_application_id: string; charity_name: string | null;
}

export interface AdminChecks {
  id: string;
  checks: CharityCheck[];
  pending_wallet: string | null;
  approval_override: { reason: string; at: string } | null;
}
