// BTC donations: BOB Gateway delivers USDC or cbBTC on Base (the charity's choice) to the charity's donation
// address (a forwarder of BtcDonationRouter); this server then calls `flush`, which pays 97.5% to the charity and
// 2.5% to the platform treasury in one transaction, and records the donation.
//
// Two ways in:
// - "direct": the donor's own wallet pays a Gateway deposit address the exact quoted amount within ~10 minutes.
// - "relay": the donor pays from an exchange or app to an address of ours (btcRelay.ts) that never expires and
//   takes any amount. Once the payment has a confirmation, the server makes a Gateway order for what arrived, less
//   this hop's network fee, signs the payment to it and hands it to Gateway (/v4/register-tx), which broadcasts it.
//
// Env: C4C_BTC_ROUTER (BtcDonationRouter on Base), C4C_KEEPER_KEY (pays Base gas for flush; holds CURATOR_ROLE so
// approved charities are verified on Base), C4C_BTC_RELAY_XPRV (relay addresses; optional), BOB_GATEWAY_KEY
// (optional), UNIBLOCK_API_KEY or RPC_8453.
import type { Db } from "mongodb";
import { randomUUID } from "node:crypto";
import { createPublicClient, createWalletClient, http, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { observeVaultOrder } from "./btcVault";
import * as btcSigner from "@scure/btc-signer";
import { hex as hexCodec } from "@scure/base";
import { DUST_SATS, feeRate, relayAddress, relayEnabled, signSpend, spendFee, txKnown, broadcast, utxosOf, type Output, type Utxo } from "./btcRelay";

export const BASE_CHAIN_ID = 8453;
export const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
export const BASE_CBBTC = "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf";
export const MIN_SATS = 25_000; // Gateway's current minimum for BTC -> Base
export const MAX_SATS = 100_000_000; // 1 BTC per order
/** What exchange donors are asked to send at least: Gateway's minimum plus room for the exchange's fee and our hop. */
export const RELAY_MIN_SATS = 30_000;
/**
 * Relay and vault addresses never close (they are shown with no deadline). Unpaid past this age they are looked at
 * once a day instead of every few minutes, so a late payment is still forwarded, refunded or recorded.
 */
const DORMANT_AFTER_MS = 30 * 24 * 3_600_000;
const DORMANT_CHECK_MS = 24 * 3_600_000;
/** How often an address unpaid for over an hour (but not yet dormant) is looked at. */
const IDLE_CHECK_MS = 10 * 60_000;
/** When an unpaid relay or vault address should next be looked at. */
const nextCheckAt = (o: any): Date | null => {
  const age = Date.now() - new Date(o.created_at).getTime();
  if (age > DORMANT_AFTER_MS) return new Date(Date.now() + DORMANT_CHECK_MS);
  if (age > 3_600_000) return new Date(Date.now() + IDLE_CHECK_MS);
  return null; // young: every pass
};
/** A payment too small to convert waits this long (from when it was first seen) for the donor to send the rest. */
const RELAY_TOPUP_MS = 2 * 3_600_000;
/** A Gateway order stops taking payment 10–11 minutes after it is made (measured 12-04). */
const GATEWAY_ORDER_LIFE_MS = 9 * 60_000;

/** What a charity can receive Bitcoin donations as. cbBTC goes through Across, which needs at least 3% slippage. */
export const PAYOUTS = {
  usdc: { token: BASE_USDC, symbol: "USDC", decimals: 6, slippageBps: 100 },
  cbbtc: { token: BASE_CBBTC, symbol: "cbBTC", decimals: 8, slippageBps: 300 },
} as const;
export type Payout = keyof typeof PAYOUTS;
export const isPayout = (p: unknown): p is Payout => p === "usdc" || p === "cbbtc";
const payoutOf = (x: { btc_payout?: unknown; payout?: unknown }): Payout => (isPayout(x.payout) ? x.payout : isPayout(x.btc_payout) ? x.btc_payout : "usdc");
const GATEWAY = (process.env.BOB_GATEWAY_URL ?? "https://gateway-api-mainnet.gobob.xyz").replace(/\/+$/, "");
const ESPLORA = (process.env.BTC_ESPLORA_URL ?? "https://mempool.space/api").replace(/\/+$/, "");
const ZERO = "0x0000000000000000000000000000000000000000";

const ROUTER_ABI = parseAbi([
  "function forwarderFor(address charity) view returns (address)",
  "function verifiedCharity(address) view returns (bool)",
  "function feeBps() view returns (uint256)",
  "function flush(address charity, address token) returns (uint256 amount, uint256 toCharity, uint256 fee)",
  "function setCharity(address charity, bool verified)",
  "event Donated(address indexed charity, address indexed forwarder, address indexed token, uint256 amount, uint256 toCharity, uint256 fee)",
]);
const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export function baseRpc() {
  if (process.env.RPC_8453) return process.env.RPC_8453;
  const key = process.env.UNIBLOCK_API_KEY;
  return key ? `https://api.uniblock.dev/uni/v1/json-rpc?chainId=8453&apiKey=${encodeURIComponent(key)}` : "https://mainnet.base.org";
}
const router = () => (process.env.C4C_BTC_ROUTER ?? "").toLowerCase() as Address;
export const btcEnabled = () => /^0x[0-9a-f]{40}$/.test(router());
const pub = () => createPublicClient({ chain: base, transport: http(baseRpc()) });
function keeper() {
  const k = process.env.C4C_KEEPER_KEY;
  if (!k) throw new Error("C4C_KEEPER_KEY is not set");
  const account = privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex);
  return { account, wallet: createWalletClient({ account, chain: base, transport: http(baseRpc()) }) };
}

/** Mainnet Bitcoin address: bech32 (bc1q / bc1p) or legacy base58 (1 / 3). Checked again by Gateway. */
export const isBtcAddress = (a: unknown): a is string =>
  typeof a === "string" && (/^bc1[ac-hj-np-z02-9]{11,71}$/.test(a) || /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(a));

async function gw<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.BOB_GATEWAY_KEY) headers.authorization = `Bearer ${process.env.BOB_GATEWAY_KEY}`;
  const res = await fetch(`${GATEWAY}${path}`, { ...init, headers, signal: AbortSignal.timeout(20_000) });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(json?.error ?? `Gateway HTTP ${res.status}`), { code: json?.code, status: res.status });
  return json as T;
}

/** Bitcoin paid to an address so far, read from the Bitcoin network itself (mempool included). */
export async function btcPaidTo(address: string): Promise<{ txid: string; sats: number; confirmed: boolean } | null> {
  const get = async (path: string) => {
    const res = await fetch(`${ESPLORA}/address/${encodeURIComponent(address)}${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Bitcoin lookup HTTP ${res.status}`);
    return res.json() as Promise<any>;
  };
  // Totals come from the address summary, which covers every transaction (the tx list is paged).
  const a = await get("");
  const chain = Number(a?.chain_stats?.funded_txo_sum ?? 0), pending = Number(a?.mempool_stats?.funded_txo_sum ?? 0);
  if (!Number.isFinite(chain + pending)) throw new Error("Bitcoin lookup: bad totals");
  const sats = chain + pending;
  if (sats <= 0) return null;
  // The newest payment's id, for the donor's link: the first page of the list starts with the newest.
  const txs: any[] = await get("/txs");
  const t = txs.find((x) => (x.vout ?? []).some((v: any) => v.scriptpubkey_address === address));
  return { txid: t?.txid ?? "", sats, confirmed: pending === 0 };
}

/**
 * Extra sats to tell exchange users to send. Exchanges (Coinbase, Kraken...) take their withdrawal fee out of
 * the amount typed, and Gateway refunds a payment that arrives short (seen 12-04: Coinbase took 420 sats at
 * 1 sat/vB). A payment a little over still fills at the quoted terms. Generous on purpose: at least 1,000 sats,
 * or three times a typical send (250 vB) at the fastest current fee rate, rounded up to 100 sats.
 */
let bufferCache: { at: number; sats: number } | null = null;
export async function exchangeBufferSats(): Promise<number> {
  if (bufferCache && Date.now() - bufferCache.at < 5 * 60_000) return bufferCache.sats;
  let fastest = 5;
  try {
    const r = await fetch(`${ESPLORA}/v1/fees/recommended`, { signal: AbortSignal.timeout(8_000) });
    if (r.ok) fastest = Math.max(1, Number((await r.json())?.fastestFee) || 5);
  } catch { /* keep the fallback rate */ }
  const sats = Math.ceil(Math.max(1_000, fastest * 250 * 3) / 100) * 100;
  bufferCache = { at: Date.now(), sats };
  return sats;
}

/** The charity's donation address on Base, or null if the charity isn't verified there yet. */
export async function forwarderFor(wallet: string): Promise<Address | null> {
  const c = pub();
  const ok = await c.readContract({ address: router(), abi: ROUTER_ABI, functionName: "verifiedCharity", args: [wallet as Address] });
  if (!ok) return null;
  return c.readContract({ address: router(), abi: ROUTER_ABI, functionName: "forwarderFor", args: [wallet as Address] });
}

/** Marks a charity verified (or not) on Base. Called when an admin approves or un-approves it. */
export async function setCharityOnBase(wallet: string, verified: boolean) {
  if (!btcEnabled() || !process.env.C4C_KEEPER_KEY) return null;
  const c = pub();
  const now = await c.readContract({ address: router(), abi: ROUTER_ABI, functionName: "verifiedCharity", args: [wallet as Address] });
  if (now === verified) return null;
  const { wallet: w, account } = keeper();
  const hash = await w.writeContract({ account, address: router(), abi: ROUTER_ABI, functionName: "setCharity", args: [wallet as Address, verified] });
  await c.waitForTransactionReceipt({ hash });
  return hash;
}

export type BtcOrderStatus = "awaiting_payment" | "in_progress" | "delivered" | "donated" | "refunded" | "failed";

type Charity = { _id: string; wallet_address: string; organization_name: string; btc_payout?: unknown };

/** Gateway quote + order for `sats` of BTC delivering the payout token to `recipient`. */
async function gatewayOrder(sats: number, recipient: string, refundAddress: string, payout: Payout) {
  const p = PAYOUTS[payout];
  const q = new URLSearchParams({
    srcChain: "bitcoin", dstChain: "base", srcToken: ZERO, dstToken: p.token, amount: String(sats),
    recipient, refundAddress, slippage: String(p.slippageBps),
  });
  const quote: any = await gw(`/v4/get-quote?${q}`);
  if (!quote?.onramp) throw new Error("Gateway returned no onramp quote");
  const order: any = await gw("/v4/create-order", { method: "POST", body: JSON.stringify(quote) });
  const o = order?.onramp;
  if (!o?.order_id || !o?.address) throw new Error("Gateway returned no deposit address");
  return {
    gateway_order_id: String(o.order_id), address: String(o.address), op_return_data: (o.op_return_data as string | null) ?? null,
    expected_out_raw: String(quote.onramp.outputAmount?.amount ?? "0"),
    input_usd: quote.onramp.inputAmount?.usd ?? null, output_usd: quote.onramp.outputAmount?.usd ?? null,
  };
}

const orderBase = (opts: { charity: Charity; sats: number; refundAddress: string; userId: string | null }, fwd: Address, payout: Payout) => ({
  _id: randomUUID(), sats: opts.sats, refund_address: opts.refundAddress,
  charity_application_id: opts.charity._id, charity_wallet: opts.charity.wallet_address.toLowerCase(), forwarder: fwd.toLowerCase(),
  payout, payout_token: PAYOUTS[payout].token,
  donor_user_id: opts.userId, status: "awaiting_payment" as BtcOrderStatus, btc_txid: null as string | null,
  delivered_tx: null as string | null, flush_tx: null as string | null, created_at: new Date(), updated_at: new Date(),
});

/** Creates a Gateway order delivering the charity's payout token to its donation address ("direct": own wallets). */
export async function createBtcOrder(db: Db, prefix: string, opts: { charity: Charity; sats: number; refundAddress: string; userId: string | null }) {
  const fwd = await forwarderFor(opts.charity.wallet_address);
  if (!fwd) return { error: "This charity isn't set up for Bitcoin donations yet." as const };
  const payout = payoutOf(opts.charity);
  const g = await gatewayOrder(opts.sats, fwd, opts.refundAddress, payout);
  const doc = {
    ...orderBase(opts, fwd, payout), mode: "direct",
    gateway_order_id: g.gateway_order_id, deposit_address: g.address, op_return_data: g.op_return_data,
    expected_out_raw: g.expected_out_raw, input_usd: g.input_usd, output_usd: g.output_usd,
  };
  await db.collection(prefix + "btc_orders").insertOne(doc as any);
  return { order: doc };
}

/** Creates a relay order: an address of ours that takes any amount, with no time limit (exchanges and apps). */
export async function createRelayOrder(db: Db, prefix: string, opts: { charity: Charity; sats: number; refundAddress: string; userId: string | null }, findForwarder = forwarderFor) {
  if (!relayEnabled()) throw new Error("relay is not configured");
  const fwd = await findForwarder(opts.charity.wallet_address);
  if (!fwd) return { error: "This charity isn't set up for Bitcoin donations yet." as const };
  const payout = payoutOf(opts.charity);
  const counter: any = await db.collection(prefix + "counters").findOneAndUpdate(
    { _id: "btc_relay_index" } as any, { $inc: { n: 1 } }, { upsert: true, returnDocument: "after" },
  );
  const index = Number(counter?.n);
  if (!Number.isSafeInteger(index) || index < 1) throw new Error("relay index allocation failed");
  const doc = {
    ...orderBase(opts, fwd, payout), mode: "relay", relay_index: index, relay_state: "waiting",
    deposit_address: relayAddress(index), gateway_order_id: null, gateway_deposit_address: null,
    expected_out_raw: null, input_usd: null, output_usd: null,
  };
  await db.collection(prefix + "btc_orders").insertOne(doc as any);
  return { order: doc };
}

/** Records what has arrived at a relay address, from the Bitcoin network. Never spends. */
async function relayObserve(db: Db, prefix: string, o: any, paidTo: typeof btcPaidTo) {
  const orders = db.collection(prefix + "btc_orders");
  const paid = await paidTo(o.deposit_address).catch((e) => { console.error(`btc lookup ${o._id}:`, e?.message ?? e); return undefined; });
  const set: any = { updated_at: new Date(), btc_lookup_ok: paid !== undefined };
  if (paid) Object.assign(set, { btc_received_sats: paid.sats, btc_confirmed: paid.confirmed, btc_seen_at: o.btc_seen_at ?? new Date(), btc_txid: o.btc_txid ?? (paid.txid || null), status: "in_progress" });
  // Only while nothing has been spent from the address: afterwards Gateway's status is the one that matters.
  await orders.updateOne({ _id: o._id, relay_state: "waiting" } as any, { $set: set });
  return orders.findOne({ _id: o._id } as any);
}

const sumSats = (u: Utxo[]) => u.reduce((s, x) => s + x.value, 0);

/**
 * Moves a relay order along: once everything at its address is confirmed, makes a Gateway order for what arrived
 * (less the network fee for this hop), signs the payment to it and registers it with Gateway. Too little to
 * convert goes back to the donor's refund address. Run only from the sweep, one order at a time.
 */
export async function relayStep(db: Db, prefix: string, id: string) {
  const orders = db.collection(prefix + "btc_orders");
  let o: any = await orders.findOne({ _id: id } as any);
  if (!o || o.mode !== "relay") return o;
  if (o.relay_state === "signed") return relayRegister(db, prefix, o);
  if (o.relay_state === "refund_signed") return relayRefundResume(db, prefix, o);
  if (o.relay_state !== "waiting") return o;
  o = await relayObserve(db, prefix, o, btcPaidTo);
  const utxos = await utxosOf(o.deposit_address);
  // Wait until every payment has a confirmation: an unconfirmed one can still be replaced by its sender.
  if (!utxos.length || utxos.some((u) => !u.confirmed)) return o;
  const total = sumSats(utxos);
  const rate = await feeRate();
  const fee = total > 1_000 ? spendFee(o.relay_index, utxos, rate) : total;
  const amount = total - fee;
  // More than one Gateway order can take: return it rather than retry forever.
  if (amount > MAX_SATS) return relayRefund(db, prefix, o, utxos, rate, "above_maximum");
  if (amount < MIN_SATS) {
    // Too little to convert. Give the donor time to send the rest to the same address, then send it back.
    const since = new Date(o.btc_seen_at ?? o.updated_at).getTime();
    if (Date.now() - since < RELAY_TOPUP_MS) {
      await orders.updateOne({ _id: id, relay_state: "waiting" } as any, { $set: { relay_short: true, updated_at: new Date() } });
      return orders.findOne({ _id: id } as any);
    }
    if (total <= 1_000) return relayClose(db, prefix, o, "too_small_to_return");
    return relayRefund(db, prefix, o, utxos, rate);
  }
  let g: Awaited<ReturnType<typeof gatewayOrder>>;
  try {
    g = await gatewayOrder(amount, o.forwarder, o.refund_address, payoutOf(o));
  } catch (e: any) {
    if (e?.code === "QUOTE_AMOUNT_TOO_LOW" || e?.code === "INSUFFICIENT_AMOUNT") return relayRefund(db, prefix, o, utxos, rate);
    // Gateway refusing for a whole day (amount, route or outage): send the Bitcoin back instead of holding it.
    const since = o.relay_error_since ? new Date(o.relay_error_since).getTime() : Date.now();
    if (Date.now() - since > 24 * 3_600_000) return relayRefund(db, prefix, o, utxos, rate, "gateway_unavailable");
    await orders.updateOne({ _id: id } as any, { $set: { relay_error: String(e?.message ?? e).slice(0, 300), relay_error_since: new Date(since), updated_at: new Date() } });
    throw e;
  }
  const outs: Output[] = [{ address: g.address, amount: BigInt(amount) }];
  if (g.op_return_data) outs.push({ opReturn: g.op_return_data });
  const tx = signSpend(o.relay_index, utxos, outs);
  // Saved before Gateway sees it, so a crash between here and registering can't lose track of it.
  const r = await orders.updateOne({ _id: id, relay_state: "waiting" } as any, { $set: {
    relay_state: "signed", status: "in_progress", gateway_order_id: g.gateway_order_id, gateway_deposit_address: g.address,
    op_return_data: g.op_return_data, expected_out_raw: g.expected_out_raw, input_usd: g.input_usd, output_usd: g.output_usd,
    forward_sats: amount, relay_fee_sats: total - amount, relay_tx_hex: tx.hex, relay_txid: tx.txid, relay_short: false,
    relay_signed_at: new Date(), relay_error: null, relay_error_since: null, updated_at: new Date(),
  } });
  if (!r.modifiedCount) return orders.findOne({ _id: id } as any);
  return relayRegister(db, prefix, await orders.findOne({ _id: id } as any));
}

/** Hands the signed payment to Gateway, which checks it against the order and broadcasts it. */
async function relayRegister(db: Db, prefix: string, o: any) {
  const orders = db.collection(prefix + "btc_orders");
  try {
    await gw("/v4/register-tx", { method: "PATCH", body: JSON.stringify({ onramp: { order_id: o.gateway_order_id, bitcoin_tx_hex: o.relay_tx_hex } }) });
    await orders.updateOne({ _id: o._id, relay_state: "signed" } as any, { $set: { relay_state: "registered", relay_registered_at: new Date(), relay_error: null, updated_at: new Date() } });
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    // Gateway may have broadcast it before the error reached us.
    const known = await txKnown(o.relay_txid).catch(() => undefined);
    if (known === true) {
      await orders.updateOne({ _id: o._id, relay_state: "signed" } as any, { $set: { relay_state: "registered", relay_registered_at: new Date(), relay_error: null, updated_at: new Date() } });
    } else if (known === false && (/expired/i.test(msg) || Date.now() - new Date(o.relay_signed_at).getTime() > GATEWAY_ORDER_LIFE_MS)) {
      // Never broadcast, and the Gateway order can no longer take it: drop this attempt and make a fresh order
      // on the next sweep. The coins never left the address.
      await orders.updateOne({ _id: o._id, relay_state: "signed" } as any, {
        $set: { relay_state: "waiting", gateway_order_id: null, gateway_deposit_address: null, relay_tx_hex: null, relay_txid: null, relay_error: msg.slice(0, 300), updated_at: new Date() },
        $push: { relay_attempts: { gateway_order_id: o.gateway_order_id, relay_txid: o.relay_txid, error: msg.slice(0, 300), at: new Date() } } as any,
      });
    } else {
      await orders.updateOne({ _id: o._id } as any, { $set: { relay_error: msg.slice(0, 300), updated_at: new Date() } });
    }
  }
  return orders.findOne({ _id: o._id } as any);
}

/** Too little to convert: send it back to the donor's refund address, less the network fee. */
async function relayRefund(db: Db, prefix: string, o: any, utxos: Utxo[], rate: number, note = "below_minimum") {
  const orders = db.collection(prefix + "btc_orders");
  const total = sumSats(utxos);
  const fee = spendFee(o.relay_index, utxos, rate, o.refund_address);
  if (total - fee < DUST_SATS) return relayClose(db, prefix, o, "too_small_to_return");
  const tx = signSpend(o.relay_index, utxos, [{ address: o.refund_address, amount: BigInt(total - fee) }]);
  const r = await orders.updateOne({ _id: o._id, relay_state: "waiting" } as any, { $set: {
    relay_state: "refund_signed", relay_refund_hex: tx.hex, relay_refund_txid: tx.txid, relay_refund_sats: total - fee, relay_refund_note: note, updated_at: new Date(),
  } });
  if (!r.modifiedCount) return orders.findOne({ _id: o._id } as any);
  return relayRefundResume(db, prefix, await orders.findOne({ _id: o._id } as any));
}

async function relayRefundResume(db: Db, prefix: string, o: any) {
  const orders = db.collection(prefix + "btc_orders");
  await broadcast(o.relay_refund_hex, o.relay_refund_txid);
  await orders.updateOne({ _id: o._id, relay_state: "refund_signed" } as any, { $set: { relay_state: "refunded", status: "refunded", relay_note: o.relay_refund_note ?? "below_minimum", updated_at: new Date() } });
  return orders.findOne({ _id: o._id } as any);
}

async function relayClose(db: Db, prefix: string, o: any, note: string) {
  const orders = db.collection(prefix + "btc_orders");
  await orders.updateOne({ _id: o._id, relay_state: "waiting" } as any, { $set: { relay_state: "closed", status: "failed", relay_note: note, updated_at: new Date() } });
  return orders.findOne({ _id: o._id } as any);
}

/** Coins (txid:vout) that a relay order's own signed transactions spend. */
function ownSpends(o: any): Set<string> {
  const set = new Set<string>();
  for (const h of [o.relay_tx_hex, o.relay_refund_hex, ...((o.relay_leftovers ?? []).map((l: any) => l.hex))]) {
    if (!h) continue;
    try {
      const tx = btcSigner.Transaction.fromRaw(hexCodec.decode(h), { allowUnknownOutputs: true });
      for (let i = 0; i < tx.inputsLength; i++) {
        const inp = tx.getInput(i);
        set.add(`${hexCodec.encode(inp.txid!)}:${inp.index}`);
      }
    } catch { /* unreadable: skip */ }
  }
  return set;
}

/**
 * Relay addresses are shown with no deadline, so they are watched for good. Daily, each finished relay address is
 * checked for coins that arrived after it was done with:
 *  - "closed" (it only ever had dust): reopened, so the normal flow passes on or returns the larger amount;
 *  - registered or refunded: the extra coins are returned to the donor's refund address, less the network fee.
 */
export async function relayLeftovers(db: Db, prefix = "", lookup = utxosOf) {
  if (!relayEnabled()) return 0;
  const orders = db.collection(prefix + "btc_orders");
  const due = await orders.find({
    mode: "relay", relay_state: { $in: ["registered", "refunded", "closed"] },
    $or: [{ leftover_check_at: { $exists: false } }, { leftover_check_at: { $lte: new Date() } }],
  } as any).limit(100).toArray();
  let n = 0;
  for (const o of due as any[]) {
    // Leave a just-finished address alone for 6 hours: Gateway broadcasts a registered payment itself, so its coins
    // can look unspent for a while.
    const doneAt = new Date(o.relay_registered_at ?? o.updated_at).getTime();
    if (Date.now() - doneAt < 6 * 3_600_000) continue;
    await orders.updateOne({ _id: o._id } as any, { $set: { leftover_check_at: new Date(Date.now() + 24 * 3_600_000) } });
    try {
      // Earlier leftover returns that never reached the network: send again; after a day, forget them so their
      // coins are picked up afresh (ownSpends would otherwise treat them as spent).
      for (const l of (o.relay_leftovers ?? []) as any[]) {
        if (l.sent) continue;
        const ok = await broadcast(l.hex, l.txid).then(() => true).catch(() => false);
        if (ok) await orders.updateOne({ _id: o._id, "relay_leftovers.txid": l.txid } as any, { $set: { "relay_leftovers.$.sent": true } });
        else if (Date.now() - new Date(l.at).getTime() > 24 * 3_600_000 && (await txKnown(l.txid).catch(() => true)) === false) {
          await orders.updateOne({ _id: o._id } as any, { $pull: { relay_leftovers: { txid: l.txid } } as any });
        }
      }
      o.relay_leftovers = ((await orders.findOne({ _id: o._id } as any)) as any)?.relay_leftovers ?? [];
      // Only coins none of our own transactions already spend (forward, refund, earlier leftovers), and confirmed.
      const ours = ownSpends(o);
      const utxos = (await lookup(o.deposit_address)).filter((u) => u.confirmed && !ours.has(`${u.txid}:${u.vout}`));
      if (!utxos.length) continue;
      if (o.relay_state === "closed") {
        await orders.updateOne({ _id: o._id, relay_state: "closed" } as any, { $set: { relay_state: "waiting", status: "in_progress", relay_short: false, btc_seen_at: new Date(), updated_at: new Date(), next_check_at: null } });
        n++;
        continue;
      }
      const total = sumSats(utxos);
      const rate = await feeRate();
      if (total <= 1_000) continue;
      const fee = spendFee(o.relay_index, utxos, rate, o.refund_address);
      if (total - fee < DUST_SATS) continue;
      const tx = signSpend(o.relay_index, utxos, [{ address: o.refund_address, amount: BigInt(total - fee) }]);
      await orders.updateOne({ _id: o._id } as any, { $push: { relay_leftovers: { txid: tx.txid, hex: tx.hex, sats: total - fee, at: new Date(), sent: false } } as any });
      await broadcast(tx.hex, tx.txid);
      await orders.updateOne({ _id: o._id, "relay_leftovers.txid": tx.txid } as any, { $set: { "relay_leftovers.$.sent": true } });
      n++;
    } catch (e: any) {
      console.error(`relay leftovers ${o._id}:`, e?.message ?? e);
    }
  }
  return n;
}

/** Reads the order from Gateway and moves it along; flushes and records the donation once the payout has arrived. */
export async function refreshBtcOrder(db: Db, prefix: string, id: string, paidTo: typeof btcPaidTo = btcPaidTo) {
  const orders = db.collection(prefix + "btc_orders");
  const o: any = await orders.findOne({ _id: id } as any);
  if (!o || ["donated", "refunded", "failed"].includes(o.status)) return o;
  if (o.mode === "vault") return observeVaultOrder(db, prefix, o, paidTo);
  const relay = o.mode === "relay";
  // A relay order has no Gateway order until the server has registered its payment (relayStep, from the sweep).
  if (relay && o.relay_state !== "registered") return o.relay_state === "waiting" ? relayObserve(db, prefix, o, paidTo) : o;
  const info: any = await gw(`/v4/get-order/${encodeURIComponent(o.gateway_order_id)}`);
  const st = info?.status ?? {};
  // Gateway's in-progress state doesn't say whether Bitcoin has arrived, so ask the Bitcoin network directly.
  // (A relay order's payment to Gateway is our own registered transaction: nothing to look up.)
  const paid = st.inProgress && !relay ? await paidTo(o.deposit_address).catch((e) => { console.error(`btc lookup ${id}:`, e?.message ?? e); return undefined; }) : undefined;
  const set: any = { updated_at: new Date() };
  if (!relay) set.btc_txid = info?.srcInfo?.txHash ?? (paid?.txid || null) ?? o.btc_txid;
  if (paid) Object.assign(set, { btc_received_sats: paid.sats, btc_confirmed: paid.confirmed, btc_seen_at: o.btc_seen_at ?? new Date() });
  if (st.inProgress && !relay) set.btc_lookup_ok = paid !== undefined; // the sweep closes unpaid orders only on a lookup that worked
  if (st.success) {
    set.status = "delivered";
    const got = (st.success.received_tokens ?? [])[0];
    set.delivered_tx = got?.txHash ?? o.delivered_tx;
    set.delivered_raw = String(got?.amount ?? o.expected_out_raw ?? o.expected_usdc_raw ?? "0");
  } else if (st.refunded) set.status = "refunded";
  else if (st.failed) set.status = "failed";
  else if (st.inProgress) {
    if (relay) set.status = "in_progress";
    // Lookup failed (undefined): keep the current status rather than guess.
    else if (paid === undefined) set.status = o.status;
    else set.status = paid || info?.srcInfo?.txHash ? "in_progress" : "awaiting_payment";
  }
  await orders.updateOne({ _id: id } as any, { $set: set });
  if (set.status === "delivered") await flushAndRecord(db, prefix, id);
  return orders.findOne({ _id: id } as any);
}

export async function flushAndRecord(db: Db, prefix: string, id: string) {
  const orders = db.collection(prefix + "btc_orders");
  const o: any = await orders.findOne({ _id: id } as any);
  if (!o || o.status !== "delivered") return;
  const pay = PAYOUTS[payoutOf(o)];
  const token = pay.token as Address;
  const c = pub();
  // One flush pays out everything at the forwarder, so another order's flush may already have paid this one.
  const bal = await c.readContract({ address: token, abi: ERC20, functionName: "balanceOf", args: [o.forwarder] });
  let flushTx: Hex | null = null;
  if (bal > 0n) {
    const { wallet, account } = keeper();
    flushTx = await wallet.writeContract({ account, address: router(), abi: ROUTER_ABI, functionName: "flush", args: [o.charity_wallet, token] });
    const rc = await c.waitForTransactionReceipt({ hash: flushTx });
    if (rc.status !== "success") throw new Error(`flush failed: ${flushTx}`);
  }
  // This order's own share, from what Gateway delivered for it and the router's fee.
  const feeBps = await c.readContract({ address: router(), abi: ROUTER_ABI, functionName: "feeBps" });
  const expected = BigInt(o.expected_out_raw || o.expected_usdc_raw || "0");
  const delivered = BigInt(o.delivered_raw || expected.toString());
  const fee = (delivered * feeBps) / 10_000n;
  const toCharity = delivered - fee;
  const amount = Number(toCharity) / 10 ** pay.decimals;
  // Dollar value at the time of the quote: exact for USDC, Gateway's own price for cbBTC.
  const usd = pay.symbol === "USDC" ? amount : o.output_usd != null && expected > 0n ? (Number(o.output_usd) * Number(toCharity)) / Number(expected) : null;
  await db.collection(prefix + "donations").insertOne({
    _id: randomUUID(), donor_user_id: o.donor_user_id, charity_application_id: o.charity_application_id,
    charity_wallet: o.charity_wallet, from_address: o.forwarder, token_address: pay.token, symbol: pay.symbol, chain_id: BASE_CHAIN_ID,
    amount, amount_raw: toCharity.toString(), usd_value: usd == null ? null : Math.round(usd * 100) / 100,
    tx_hash: String(o.delivered_tx ?? `btc:${o._id}`).toLowerCase(), // Gateway's delivery tx: unique per order
    flush_tx: flushTx, source: "btc", btc_txid: o.btc_txid, sats: o.btc_received_sats ?? o.sats, platform_fee_raw: fee.toString(),
    status: "confirmed", created_at: o.created_at, confirmed_at: new Date(), block_number: null,
  } as any).catch((e: any) => { if (e?.code !== 11000) throw e; });
  await orders.updateOne({ _id: id } as any, { $set: { status: "donated", flush_tx: flushTx ?? o.flush_tx, updated_at: new Date() } });
}

/**
 * Background job: move every open order along. Direct orders unpaid after 24 hours are closed; relay and vault
 * addresses never close (checked daily once dormant). Oldest-touched first, so a long list gets round to every order.
 */
export async function sweepBtc(db: Db, prefix = "") {
  if (!btcEnabled()) return;
  const orders = db.collection(prefix + "btc_orders");
  // Only orders that are due: unpaid relay/vault addresses carry a next_check_at, so dormant ones can't crowd out
  // the rest of the queue.
  const now0 = new Date();
  const open = await orders.find({
    status: { $in: ["awaiting_payment", "in_progress", "delivered"] },
    $or: [{ next_check_at: { $exists: false } }, { next_check_at: null }, { next_check_at: { $lte: now0 } }],
  } as any).sort({ updated_at: 1 }).limit(200).toArray();
  const schedule = async (o: any) => {
    const fresh: any = await orders.findOne({ _id: o._id } as any);
    const at = fresh?.status === "awaiting_payment" ? nextCheckAt(fresh) : null;
    await orders.updateOne({ _id: o._id } as any, { $set: { next_check_at: at } });
  };
  for (const o of open as any[]) {
    if (o.mode === "vault") {
      // A vault address belongs to the charity and never closes: follow it until a gift confirms.
      await observeVaultOrder(db, prefix, o, btcPaidTo).catch((e) => { console.error(`vault order ${o._id}:`, e?.message ?? e); return null; });
      await schedule(o);
      continue;
    }
    const relayPending = o.mode === "relay" && o.relay_state !== "registered";
    const step = relayPending ? (relayEnabled() ? relayStep(db, prefix, o._id) : Promise.resolve(o)) : refreshBtcOrder(db, prefix, o._id);
    const now: any = await step.catch((e) => { console.error(`btc order ${o._id}:`, e?.message ?? e); return null; });
    // Relay addresses never close either, so a late payment is still passed on or refunded.
    if (relayPending) await schedule(o);
    // A direct (Gateway) order unpaid after 24 hours is closed: Gateway refunds anything sent to it later. Close it
    // only when this pass's Bitcoin lookup worked and found nothing.
    if (o.mode !== "relay" && now?.status === "awaiting_payment" && now.btc_lookup_ok === true && Date.now() - new Date(o.created_at).getTime() > 24 * 3_600_000) {
      await orders.updateOne({ _id: o._id, status: "awaiting_payment" }, { $set: { status: "failed", updated_at: new Date() } });
    }
  }
}

/** One-off sync: every approved charity verified on Base. */
export async function syncApprovedCharities(db: Db, prefix = "") {
  if (!btcEnabled() || !process.env.C4C_KEEPER_KEY) return 0;
  let n = 0;
  for (const a of await db.collection(prefix + "charity_applications").find({ status: "approved" }).toArray() as any[]) {
    if (await setCharityOnBase(a.wallet_address, true).catch((e) => { console.error("setCharity:", e?.message ?? e); return null; })) n++;
  }
  return n;
}
