// Client for c4c-api, our own backend, served from the same origin at /api (see server/).
// The session lives in an httpOnly cookie, so nothing here stores or sees a token.
import type { VaultStatus } from "@/lib/btcVault";

const BASE = (import.meta.env.VITE_C4C_API_URL as string | undefined)?.replace(/\/+$/, "") || "/api";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function call<T>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, body?: unknown): Promise<T> {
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
  email: string;
  user_metadata: { contact_name?: string };
  roles: string[];
}

export type Category = "education" | "health" | "environment" | "humanitarian" | "animals" | "arts_culture" | "community" | "other";
export type ApplicationStatus = "pending" | "under_review" | "approved" | "rejected";

export interface CharityApplication {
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
  signUp: (email: string, password: string, contact_name: string) => call<{ user: AppUser }>("POST", "/auth/signup", { email, password, contact_name }),
  signIn: (email: string, password: string) => call<{ user: AppUser }>("POST", "/auth/signin", { email, password }),
  signOut: () => call<{ ok: true }>("POST", "/auth/signout", {}),

  charities: (limit?: number) => call<PublicCharity[]>("GET", `/charities${limit ? `?limit=${limit}` : ""}`),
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
  setVault: (id: string, k: { xpub: string; fingerprint: string }) => call<{ ok: true }>("PUT", `/applications/${encodeURIComponent(id)}/btc-vault`, k),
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
export interface AdminApplication extends CharityApplication {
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
