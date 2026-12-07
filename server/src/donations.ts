// Confirms recorded donations against the chain they were made on: Arbitrum One for new gifts (USDC into
// CharityClaims, C4C straight to the charity), Polygon for gifts recorded before the move. Ported from the old `verify-donation` Supabase function,
// now covering both donation assets (C4C and USDC), donations through the fee router, and checking the sender
// as well as the recipient.
//
// A donation is `confirmed` once its transaction succeeded, emitted a Transfer of the recorded token from
// the recorded sender to the charity's wallet for exactly the recorded amount, and sits MIN_CONFIRMATIONS
// deep. A receipt that doesn't match is `failed`. No receipt yet stays `pending`; after a day it is `failed`.
import type { Db } from "mongodb";

export const POLYGON_CHAIN_ID = 137;
export const ARBITRUM_CHAIN_ID = 42161;
export const ASSETS = {
  /** Polygon, before the move to Arbitrum: old records only. */
  C4C: { symbol: "C4C", address: "0x8fd0195469b51a935dc3c48617ced6b400e38c9c", decimals: 18, chain_id: POLYGON_CHAIN_ID },
  USDC: { symbol: "USDC", address: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359", decimals: 6, chain_id: POLYGON_CHAIN_ID },
  /** Arbitrum One: the new C4C and native USDC. */
  C4C_ARB: { symbol: "C4C", address: "0x3687dacd1b70447aa4fd9073cf2f4e3cd1aa335d", decimals: 18, chain_id: ARBITRUM_CHAIN_ID },
  USDC_ARB: { symbol: "USDC", address: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", decimals: 6, chain_id: ARBITRUM_CHAIN_ID },
} as const;
/** Tokens donors can give in now (the site only offers these). */
export const LIVE_ASSETS = [ASSETS.USDC_ARB, ASSETS.C4C_ARB] as const;
export const USDC_ADDRESSES = [ASSETS.USDC.address, ASSETS.USDC_ARB.address];

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const MIN_CONFIRMATIONS = Number(process.env.MIN_CONFIRMATIONS ?? "3");
/** Arbitrum makes a block about every quarter second, so a few blocks is under a second; wait for 20. */
const MIN_CONFIRMATIONS_ARB = Number(process.env.MIN_CONFIRMATIONS_ARB ?? "20");
const GIVE_UP_MS = 24 * 3_600_000;

/** Polygon RPC: RPC_137 override, else Uniblock with UNIBLOCK_API_KEY, else the public endpoint. */
export function polygonRpc() {
  if (process.env.RPC_137) return process.env.RPC_137;
  const key = process.env.UNIBLOCK_API_KEY;
  return key ? `https://api.uniblock.dev/uni/v1/json-rpc?chainId=137&apiKey=${encodeURIComponent(key)}` : "https://polygon-rpc.com";
}

/** Arbitrum One RPC: RPC_42161 override, else Alchemy with ALCHEMY_API_KEY, else Uniblock with UNIBLOCK_API_KEY. */
export function arbitrumRpc() {
  if (process.env.RPC_42161) return process.env.RPC_42161;
  if (process.env.ALCHEMY_API_KEY) return `https://arb-mainnet.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY}`;
  const key = process.env.UNIBLOCK_API_KEY;
  return key ? `https://api.uniblock.dev/uni/v1/json-rpc?chainId=42161&apiKey=${encodeURIComponent(key)}` : "https://arb1.arbitrum.io/rpc";
}

const rpcUrl = (chainId: number) => (chainId === ARBITRUM_CHAIN_ID ? arbitrumRpc() : polygonRpc());

async function rpc<T>(method: string, params: unknown[], chainId: number = POLYGON_CHAIN_ID): Promise<T> {
  const res = await fetch(rpcUrl(chainId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`RPC ${method} HTTP ${res.status}`);
  const json: any = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result as T;
}

type Outcome = { outcome: "confirmed"; blockNumber: number; giftId?: string } | { outcome: "failed" | "pending" };
export interface Receipt { status: string; blockNumber: string; logs: { address: string; topics: string[]; data: string }[] }
export interface DonationClaim { tx_hash: string; token_address: string; from_address: string; charity_wallet: string; amount_raw: string; chain_id?: number }
const topicAddress = (t: string | undefined) => "0x" + (t ?? "").slice(-40).toLowerCase();
const word = (data: string, i: number) => BigInt("0x" + data.slice(2 + i * 64, 2 + (i + 1) * 64));

/** Donated(address donor, address charity, bytes32 ref, uint256 amount, uint256 toCharity, uint256 fee) */
const ROUTER_DONATED = "0x80fdd56ba503d0adbbfe7f1998c4854a46a2f6cc83e4303be59a7b6e4973fec8";
/** CharityClaims: Donated(uint256 indexed id, address indexed donor, address indexed charity, bytes32 ref, uint256 amount, uint256 feeBps) */
const CLAIMS_DONATED = "0x072e7ce99ebf8beff9f11a8b34125e424838d32849c4ccb06fc12b9e462844f7";
/** The DonationRouter for USDC on Polygon (C4C_DONATION_ROUTER); empty until it is deployed. */
export const donationRouter = () => (process.env.C4C_DONATION_ROUTER ?? "").toLowerCase();
/** CharityClaims for USDC on Arbitrum One (C4C_CHARITY_CLAIMS): gifts wait there until the charity claims them. */
export const charityClaims = () => (process.env.C4C_CHARITY_CLAIMS ?? "").toLowerCase();

type Match = { ok: false } | { ok: true; giftId?: string };

/**
 * Does this receipt pay the recorded donation? Either a direct Transfer of the token from the donor to the
 * charity for the full amount; a donation through the router (USDC), whose event names the donor, the charity
 * and the full amount, with the fee taken out of it; or a gift to the charity in CharityClaims (USDC), which waits
 * there for the charity to claim. A CharityClaims match returns the gift's id.
 */
export function matchReceipt(receipt: Receipt, d: DonationClaim, router = donationRouter(), claims = charityClaims()): Match {
  for (const log of receipt.logs) {
    const at = log.address.toLowerCase();
    const topic0 = (log.topics[0] ?? "").toLowerCase();
    try {
      if (at === d.token_address && topic0 === TRANSFER_TOPIC) {
        if (topicAddress(log.topics[1]) === d.from_address && topicAddress(log.topics[2]) === d.charity_wallet && BigInt(log.data) === BigInt(d.amount_raw)) return { ok: true };
      } else if (router && at === router && topic0 === ROUTER_DONATED && d.token_address === ASSETS.USDC.address) {
        if (topicAddress(log.topics[1]) === d.from_address && topicAddress(log.topics[2]) === d.charity_wallet && word(log.data, 0) === BigInt(d.amount_raw)) return { ok: true };
      } else if (claims && at === claims && topic0 === CLAIMS_DONATED && d.token_address === ASSETS.USDC_ARB.address) {
        if (topicAddress(log.topics[2]) === d.from_address && topicAddress(log.topics[3]) === d.charity_wallet && word(log.data, 1) === BigInt(d.amount_raw))
          return { ok: true, giftId: BigInt(log.topics[1]!).toString() };
      }
    } catch {
      /* a malformed log never matches */
    }
  }
  return { ok: false };
}

export const receiptPays = (receipt: Receipt, d: DonationClaim, router = donationRouter(), claims = charityClaims()) =>
  matchReceipt(receipt, d, router, claims).ok;

export async function evaluate(d: DonationClaim): Promise<Outcome> {
  const chainId = d.chain_id ?? POLYGON_CHAIN_ID;
  const receipt = await rpc<Receipt | null>("eth_getTransactionReceipt", [d.tx_hash], chainId);
  if (!receipt) return { outcome: "pending" };
  if (receipt.status !== "0x1") return { outcome: "failed" };
  const m = matchReceipt(receipt, d);
  if (!m.ok) return { outcome: "failed" };
  const block = Number(BigInt(receipt.blockNumber));
  const head = Number(BigInt(await rpc<string>("eth_blockNumber", [], chainId)));
  if (head - block < (chainId === ARBITRUM_CHAIN_ID ? MIN_CONFIRMATIONS_ARB : MIN_CONFIRMATIONS)) return { outcome: "pending" };
  return { outcome: "confirmed", blockNumber: block, ...(m.giftId ? { giftId: m.giftId } : {}) };
}

/** Check one pending donation, retrying `attempts` times 3 s apart while it is still pending. */
export async function verifyDonation(db: Db, id: string, attempts = 1) {
  const donations = db.collection<any>("donations");
  const d = await donations.findOne({ _id: id, status: "pending" });
  if (!d) return "gone";
  let r: Outcome = { outcome: "pending" };
  for (let i = 0; i < attempts; i++) {
    r = await evaluate(d);
    if (r.outcome !== "pending") break;
    if (i + 1 < attempts) await new Promise((ok) => setTimeout(ok, 3000));
  }
  if (r.outcome === "pending" && Date.now() - new Date(d.created_at).getTime() > GIVE_UP_MS) r = { outcome: "failed" };
  if (r.outcome === "confirmed") {
    await donations.updateOne({ _id: id, status: "pending" }, { $set: { status: "confirmed", block_number: r.blockNumber, confirmed_at: new Date(), ...(r.giftId ? { claim_gift_id: r.giftId, claim_state: "waiting" } : {}) } });
  } else if (r.outcome === "failed") {
    await donations.updateOne({ _id: id, status: "pending" }, { $set: { status: "failed", failed_at: new Date() } });
  }
  return r.outcome;
}

/** One pass over pending donations; each is isolated so one RPC error doesn't stop the rest. */
export async function sweep(db: Db) {
  const pending = await db.collection<any>("donations").find({ status: "pending" }, { projection: { _id: 1 } }).limit(100).toArray();
  for (const p of pending) {
    try { await verifyDonation(db, p._id, 1); } catch (e: any) { console.error(`sweep ${p._id}:`, e?.message ?? e); }
  }
  return pending.length;
}

export type GiftState = "waiting" | "claimed" | "reclaimed";
export interface GiftOnChain { state: GiftState; fee_bps: number; created_at: number; amount_raw: string; charity: string; donor: string }
const GIFT_STATES: Record<number, GiftState> = { 1: "waiting", 2: "claimed", 3: "reclaimed" };

/** Read gifts from CharityClaims: `gifts(uint256)` returns (donor, createdAt, feeBps, state, charity, amount). */
export async function readGifts(ids: string[], claims = charityClaims()): Promise<Map<string, GiftOnChain>> {
  const out = new Map<string, GiftOnChain>();
  if (!claims) return out;
  await Promise.all(ids.map(async (id) => {
    const data = "0xd6065935" + BigInt(id).toString(16).padStart(64, "0");
    const res = await rpc<string>("eth_call", [{ to: claims, data }, "latest"], ARBITRUM_CHAIN_ID);
    const state = GIFT_STATES[Number(word(res, 3))];
    if (!state) return;
    out.set(id, {
      state, fee_bps: Number(word(res, 2)), created_at: Number(word(res, 1)), amount_raw: word(res, 5).toString(),
      charity: "0x" + word(res, 4).toString(16).padStart(40, "0"), donor: "0x" + word(res, 0).toString(16).padStart(40, "0"),
    });
  }));
  return out;
}

/** Bring the recorded claim state of these donations up to date with the chain. */
export async function syncGiftStates(db: Db, rows: any[], collection = "donations") {
  const waiting = rows.filter((r) => r.claim_gift_id && r.claim_state === "waiting");
  if (!waiting.length) return rows;
  const onChain = await readGifts(waiting.map((r) => r.claim_gift_id));
  for (const r of waiting) {
    const g = onChain.get(r.claim_gift_id);
    if (!g) continue;
    r.claim_fee_bps = g.fee_bps;
    if (g.state !== "waiting") {
      r.claim_state = g.state;
      await db.collection<any>(collection).updateOne({ _id: r._id }, { $set: { claim_state: g.state, claim_settled_at: new Date() } });
    }
  }
  return rows;
}
