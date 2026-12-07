// End-to-end check of c4c-api against a real MongoDB (a throwaway database, dropped at the end) and, for the
// donation checker, the real Polygon chain. Run with the API's env loaded:
//   set -a; . ~/.c4c-api.env; set +a; bun scripts/e2e.ts
import { MongoClient } from "mongodb";
import { createApp, ensureIndexes } from "../src/app";
import { ASSETS, evaluate, matchReceipt, polygonRpc, receiptPays } from "../src/donations";
import { createRelayOrder, refreshBtcOrder, relayLeftovers, relayStep, sweepBtc } from "../src/btc";
import { HDKey } from "@scure/bip32";
import * as bitcoin from "@scure/btc-signer";
import { hex } from "@scure/base";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import * as vc from "../src/vaultCore";
import { alertNewDonations, sendPendingAlertEmails } from "../src/alerts";
import { usdcClaimReminders } from "../src/claims";
import { CLAIMED_TOPIC, scanClaimFees } from "../src/claimFees";
import { vaultLateGifts, vaultReminders } from "../src/btcVault";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ownershipMessage } from "../src/signatures";

const ORIGIN = "https://crypto4ac.com";
const mongo = await new MongoClient(process.env.MONGO_URI!).connect();
const db = mongo.db(process.env.MONGO_DB ?? "c4c");
const P = `e2e_${Date.now().toString(36)}_`;
await ensureIndexes(db, P);
const verified = new Set<string>();
const checked: string[] = [];
// Bitcoin donations: stand-ins for BOB Gateway and Base, so nothing here touches mainnet.
process.env.C4C_BTC_ROUTER = "0x1bf41edfc07a9e73ed61bda50086c664003297d1";
const baseVerified: [string, boolean][] = [];
const btcCalls: any[] = [];
delete process.env.ALCHEMY_API_KEY; // stand-ins below play the Bitcoin network
// A throwaway relay key (never the real one): addresses derived from it are only ever used against stand-ins.
process.env.C4C_BTC_RELAY_XPRV = HDKey.fromMasterSeed(new Uint8Array(32).fill(7)).privateExtendedKey;
const FWD = "0x" + "fd".repeat(20);
// Charity Bitcoin vaults: a throwaway platform co-signer key and treasury address.
const COSIGNER = HDKey.fromMasterSeed(new Uint8Array(32).fill(11));
process.env.C4C_BTC_COSIGNER_XPRV = COSIGNER.privateExtendedKey;
const TREASURY = bitcoin.p2wpkh(HDKey.fromMasterSeed(new Uint8Array(32).fill(12)).derive("m/84'/0'/0'/0/0").publicKey!, bitcoin.NETWORK).address!;
process.env.C4C_BTC_TREASURY_ADDRESS = TREASURY;
// What the Bitcoin network holds at each vault address (stand-in for mempool.space), and what gets broadcast.
const vaultNet = new Map<string, { txid: string; vout: number; value: number; confirmed: boolean; height: number | null }[]>();
const vaultSent: string[] = [];
const claimCalls: any[] = [];
const walletProofs: any[] = [];
const kybCompany = new Map<string, string>();
const IRS: Record<string, any> = {
  "530196605": { ein: "530196605", name: "Clean Water Test", city: "Austin", state: "TX", country: "United States", codes: "PC" },
};
const app = createApp({
  db, prefix: P, origins: [ORIGIN], secureCookie: false, adminEmails: ["Boss@Example.org"],
  verification: async (id) => ({ verified: verified.has(id) }),
  verify: async (_db, id) => { checked.push(id); return "pending"; },
  setCharityOnBase: async (wallet, v) => { baseVerified.push([wallet, v]); return null; },
  createBtcOrder: async (d, prefix, opts) => {
    btcCalls.push(opts);
    const order = { _id: "btc_" + btcCalls.length, gateway_order_id: "gw1", deposit_address: "bc1q" + "w".repeat(38), sats: opts.sats,
      refund_address: opts.refundAddress, charity_application_id: opts.charity._id, charity_wallet: opts.charity.wallet_address, forwarder: "0x" + "fd".repeat(20),
      expected_usdc_raw: "51679103", donor_user_id: opts.userId, status: "awaiting_payment", created_at: new Date(), updated_at: new Date() };
    await d.collection(prefix + "btc_orders").insertOne(order as any);
    return { order } as any;
  },
  createRelayOrder: (d, prefix, opts) => createRelayOrder(d, prefix, opts, async () => FWD as any),
  refreshBtcOrder: async (d, prefix, id) => d.collection(prefix + "btc_orders").findOne({ _id: id } as any),
  exchangeBufferSats: async () => 1200,
  vaultLookup: async (address: string) => vaultNet.get(address) ?? [],
  vaultTip: async () => 930_000,
  vaultBroadcast: async (txHex: string, txid: string) => { vaultSent.push(txHex); return txid; },
  vaultPrecheck: async () => null, // no Bitcoin node in tests: the coins here are stand-ins
  verifyApi: {
    walletProof: async (id, wallet, nonce, signature) => { walletProofs.push({ id, wallet, nonce, signature }); return { verified: true }; },
    kybToken: async (id) => ({ token: "kyb-" + id, applicantId: "kyb-applicant" }),
    verification: async (id) => verified.has(id)
      ? { application_id: id, wallet_verified: true, kyb_status: "verified", verified: true, kyb_company_name: kybCompany.get(id) ?? "Clean Water Test Inc." }
      : { application_id: id, wallet_verified: false, kyb_status: "none", verified: false },
  },
  irsLookup: (ein) => IRS[ein] ?? null,

  claimTerms: async () => ({ fee_bps: 250, discount_fee_bps: 200, discount_min_locked: "1000000000000000000000000", has_discount: false, nonce: "0", locked: "0", lock_end: 0 }),
  submitClaim: async (charity, ids, to, deadline, signature) => { claimCalls.push({ charity, ids: ids.map(String), to, deadline: String(deadline), signature }); return { tx_hash: "0x" + "c1".repeat(32), to_charity_raw: "4875000", fee_raw: "125000" }; },
});

let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) throw new Error(`FAILED: ${name}\n${JSON.stringify(detail, null, 2)}`);
  passed++;
  console.log(`  ok  ${name}`);
}
/** A browser: keeps its own session cookie. */
function browser() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { ...(cookie ? { cookie } : {}), ...headers };
    if (method !== "GET") { h.origin ??= ORIGIN; h["content-type"] ??= "application/json"; }
    const res = await app.request(`/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!.endsWith("=") ? "" : set.split(";")[0]!;
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
}

const WALLET = "0x1111111111111111111111111111111111111111";
const form = {
  agreement_version: "2026-12-06",
  organization_name: "Clean Water Test", category: "environment", contact_name: "Ana Test", contact_email: "ana@example.org",
  address_line1: "1 Main St", city: "Austin", postal_code: "78701", country: "United States", wallet_address: WALLET,
  mission_statement: "Wells for villages.", website: "example.org", tax_id: "530196605",
};

try {
  const charity = browser(), donor = browser(), admin = browser(), stranger = browser();

  console.log("accounts");
  check("sign-up works", (await charity("POST", "/auth/signup", { email: "Ana@Example.org", password: "secret1", contact_name: "Ana" })).status === 200);
  check("a second sign-up with the same email is refused", (await stranger("POST", "/auth/signup", { email: "ana@example.org", password: "secret1" })).status === 409);
  check("short passwords are refused", (await stranger("POST", "/auth/signup", { email: "x@example.org", password: "123" })).status === 400);
  const me = await charity("GET", "/auth/me");
  check("the session cookie signs her in", me.body.user?.email === "ana@example.org" && me.body.user.user_metadata.contact_name === "Ana", me.body);
  check("a wrong password is refused", (await stranger("POST", "/auth/signin", { email: "ana@example.org", password: "nope123" })).status === 401);
  check("writes from another site are refused", (await stranger("POST", "/auth/signin", { email: "ana@example.org", password: "secret1" }, { origin: "https://evil.example" })).status === 403);
  check("writes that aren't JSON are refused", (await stranger("POST", "/auth/signin", undefined, { "content-type": "text/plain" })).status === 415);
  await donor("POST", "/auth/signup", { email: "dan@example.org", password: "secret2", contact_name: "Dan" });
  await admin("POST", "/auth/signup", { email: "root@example.org", password: "secret3", contact_name: "Root" });

  console.log("applications");
  check("signed-out visitors can't apply", (await stranger("POST", "/applications", form)).status === 401);
  check("applying without accepting the agreement is refused", (await charity("POST", "/applications", { ...form, agreement_version: undefined })).status === 400);
  check("a bad payout wallet is refused", (await charity("POST", "/applications", { ...form, wallet_address: "0x12" })).status === 400);
  check("a US organization must give its EIN", (await charity("POST", "/applications", { ...form, tax_id: "" })).status === 400 && (await charity("POST", "/applications", { ...form, tax_id: "12-34" })).status === 400);
  const created = await charity("POST", "/applications", form);
  check("she applies", created.status === 200 && !!created.body.id, created.body);
  check("her acceptance of the agreement is recorded", (await db.collection<any>(P + "charity_applications").findOne({ _id: created.body.id }))?.agreement?.version === "2026-12-06");
  const appId: string = created.body.id;
  check("the EIN is stored in the usual form", (await db.collection<any>(P + "charity_applications").findOne({ _id: appId }))?.tax_id === "53-0196605");
  const mine = await charity("GET", "/applications/mine");
  check("her dashboard lists it as pending", mine.body.length === 1 && mine.body[0].status === "pending" && mine.body[0].id === appId, mine.body);
  check("another user can't read it", (await donor("GET", `/applications/${appId}`)).status === 404);
  check("she can edit it", (await charity("PATCH", `/applications/${appId}`, { ...form, city: "Dallas" })).status === 200 && (await charity("GET", `/applications/${appId}`)).body.city === "Dallas");
  check("but not swap the payout wallet", (await charity("PATCH", `/applications/${appId}`, { ...form, wallet_address: "0x2222222222222222222222222222222222222222" })).status === 400);
  check("the public directory is still empty", (await stranger("GET", "/charities")).body.length === 0);

  console.log("admin review");
  check("non-admins can't list applications", (await donor("GET", "/admin/applications")).status === 403);
  const root = await db.collection<any>(P + "users").findOne({ email: "root@example.org" });
  await db.collection(P + "user_roles").insertOne({ user_id: root._id, role: "admin" });
  check("the admin sees every application", (await admin("GET", "/admin/applications")).body.length === 1);
  check("the admin can read it", (await admin("GET", `/applications/${appId}`)).status === 200);
  check("and open its file", (await admin("GET", `/admin/applications/${appId}`)).body.id === appId);
  check("an admin can read a charity's checks to see what it sees", (await admin("GET", `/applications/${appId}/checks`)).status === 200);
  check("another charity or donor still can't", (await donor("GET", `/applications/${appId}/checks`)).status === 404);
  check("an admin can read its alerts", Array.isArray((await admin("GET", `/admin/applications/${appId}/alerts`)).body.alerts));
  check("non-admins can't see the desk's figures", (await donor("GET", "/admin/overview")).status === 403);
  const desk = (await admin("GET", "/admin/overview")).body;
  check("the desk counts one application in review", desk.in_review === 1 && desk.listed === 0 && desk.usdc_waiting === 0, desk);
  check("the admin can list gifts and Bitcoin gifts", Array.isArray((await admin("GET", "/admin/donations")).body) && Array.isArray((await admin("GET", "/admin/btc-orders")).body));
  const early = await admin("POST", `/admin/applications/${appId}/status`, { status: "approved" });
  check("approval is refused until wallet + KYB are verified", early.status === 409, early.body);
  verified.add(appId);
  check("then it goes through", (await admin("POST", `/admin/applications/${appId}/status`, { status: "approved" })).status === 200);
  check("and the charity is told it's approved", !!(await db.collection<any>(P + "alerts").findOne({ application_id: appId, kind: "application_approved" })));

  console.log("claim fees");
  {
    // A gift claimed straight from the charity's wallet: the scanner reads the Claimed event and records its fee.
    const pad = (h: string) => h.replace(/^0x/, "").padStart(64, "0");
    await db.collection(P + "donations").insertOne({ _id: "e2e-fee-gift", charity_application_id: appId, charity_wallet: WALLET, status: "confirmed", claim_gift_id: "424242", claim_state: "waiting", amount: 100, amount_raw: "100000000", tx_hash: "0x" + "fe".repeat(32), token_address: ASSETS.USDC_ARB.address, created_at: new Date() } as any);
    const head = 530_889_301 + 40;
    const fake = async (method: string, params: any[]): Promise<any> => {
      if (method === "eth_blockNumber") return "0x" + head.toString(16);
      if (method === "eth_getBlockByNumber") return { timestamp: "0x" + Math.floor(Date.now() / 1000).toString(16) };
      if (method === "eth_getLogs") return params[0].topics[0] === CLAIMED_TOPIC ? [{
        topics: [CLAIMED_TOPIC, "0x" + pad((424242).toString(16)), "0x" + pad(WALLET)],
        data: "0x" + pad(WALLET) + pad((97_500_000).toString(16)) + pad((2_500_000).toString(16)),
        transactionHash: "0x" + "c1".repeat(32), blockNumber: "0x" + (head - 30).toString(16),
      }] : [];
      throw new Error(method);
    };
    check("the scanner records one claim", (await scanClaimFees(db, P, fake as any)) === 1);
    const g: any = await db.collection(P + "donations").findOne({ _id: "e2e-fee-gift" } as any);
    check("the gift shows claimed, with its $2.50 fee and the claim transaction", g.claim_state === "claimed" && g.claim_fee === 2.5 && g.claim_fee_raw === "2500000" && g.claim_tx_hash === "0x" + "c1".repeat(32), g);
    check("a second pass starts where the first stopped", (await scanClaimFees(db, P, fake as any)) === 0);
    const desk = (await admin("GET", "/admin/overview")).body;
    check("the desk totals the fee for the month", desk.fees_month === 2.5 && desk.fees_all_time === 2.5, desk);
    await db.collection(P + "donations").deleteOne({ _id: "e2e-fee-gift" } as any);
  }
  check("an approved application can't be edited", (await charity("PATCH", `/applications/${appId}`, form)).status === 409);
  const pub = (await stranger("GET", "/charities")).body;
  check("the public directory shows it with no contact details", pub.length === 1 && pub[0].wallet_address === WALLET && !("contact_email" in pub[0]) && !("user_id" in pub[0]), pub);

  check("approval also verifies the charity on Base for Bitcoin gifts", baseVerified.some(([w, v]) => w === WALLET && v), baseVerified);

  console.log("bitcoin donations");
  const btc = { charity_application_id: appId, sats: 100000, refund_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" };
  check("the config says Bitcoin is on, with the minimum", (await stranger("GET", "/btc/config")).body.enabled === true && (await stranger("GET", "/btc/config")).body.min_sats === 25000);
  check("the config tells exchange users how much extra to send", (await stranger("GET", "/btc/config")).body.exchange_buffer_sats === 1200);
  check("below the minimum is refused", (await stranger("POST", "/btc/orders", { ...btc, sats: 1000 })).status === 400);
  check("a refund address is required and must be Bitcoin", (await stranger("POST", "/btc/orders", { ...btc, refund_address: WALLET })).status === 400);
  check("only approved charities", (await stranger("POST", "/btc/orders", { ...btc, charity_application_id: "nope" })).status === 400);
  const ord = await stranger("POST", "/btc/orders", btc);
  check("an order returns a Bitcoin address and the exact amount", ord.status === 200 && ord.body.deposit_address.startsWith("bc1") && ord.body.btc === 0.001 && ord.body.status === "awaiting_payment", ord.body);
  check("the charity's wallet comes from its approved application", btcCalls.at(-1).charity.wallet_address === WALLET && btcCalls.at(-1).userId === null);
  check("anyone with the id can follow the order", (await stranger("GET", `/btc/orders/${ord.body.id}`)).body.status === "awaiting_payment");
  { const o = (await stranger("GET", `/btc/orders/${ord.body.id}`)).body;
    check("an order says when payment must arrive (10 minutes)", new Date(o.pay_by).getTime() - new Date(o.created_at).getTime() === 600_000, o); }
  check("unknown orders are 404", (await stranger("GET", "/btc/orders/nope")).status === 404);
  check("an order names its charity", (await stranger("GET", `/btc/orders/${ord.body.id}`)).body.charity_name === "Clean Water Test", (await stranger("GET", `/btc/orders/${ord.body.id}`)).body);
  const found = await stranger("GET", `/btc/orders?find=${btc.refund_address}`);
  check("a donor finds the donation again by refund address", found.status === 200 && found.body.length === 1 && found.body[0].id === ord.body.id && found.body[0].charity_name === "Clean Water Test", found.body);
  check("not by the deposit address, which is public on-chain", (await stranger("GET", `/btc/orders?find=${ord.body.deposit_address}`)).body.length === 0);
  check("a lookup needs a Bitcoin address", (await stranger("GET", "/btc/orders?find=hello")).status === 400);
  check("a different address finds nothing", (await stranger("GET", "/btc/orders?find=bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh")).body.length === 0);

  // Status comes from the Bitcoin network, not from Gateway's in-progress flag (which can't tell paid from unpaid).
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init?: any) => String(url).includes("/v4/get-order/")
    ? new Response(JSON.stringify({ srcInfo: { txHash: null }, status: { inProgress: { refund_tx: null, pending_btc_payment: null } } }))
    : realFetch(url, init)) as any;
  try {
    await db.collection(P + "btc_orders").updateOne({ _id: ord.body.id } as any, { $set: { status: "in_progress" } });
    let r: any = await refreshBtcOrder(db, P, ord.body.id, async () => null);
    check("no Bitcoin at the address means still waiting for payment", r.status === "awaiting_payment" && !r.btc_txid, r);
    r = await refreshBtcOrder(db, P, ord.body.id, async () => { throw new Error("lookup down"); });
    check("a failed Bitcoin lookup keeps the current status", r.status === "awaiting_payment" && r.btc_lookup_ok === false, r);
    // 25 hours old and the lookup is down: the sweep must not close it.
    await db.collection(P + "btc_orders").updateOne({ _id: ord.body.id } as any, { $set: { created_at: new Date(Date.now() - 25 * 3_600_000) } });
    const realPaid = globalThis.fetch;
    globalThis.fetch = (async (url: any, init?: any) => String(url).includes("mempool.space") ? new Response("down", { status: 503 }) : realPaid(url, init)) as any;
    await sweepBtc(db, P);
    globalThis.fetch = realPaid;
    check("an old order isn't closed while the Bitcoin lookup is down", (await db.collection(P + "btc_orders").findOne({ _id: ord.body.id } as any))!.status === "awaiting_payment");
    await db.collection(P + "btc_orders").updateOne({ _id: ord.body.id } as any, { $set: { created_at: new Date() } });
    r = await refreshBtcOrder(db, P, ord.body.id, async () => ({ txid: "cd".repeat(32), sats: 90000, confirmed: false }));
    check("Bitcoin at the address means payment seen, with the tx and amount", r.status === "in_progress" && r.btc_txid === "cd".repeat(32) && r.btc_received_sats === 90000, r);
    check("not by the Bitcoin tx id, which is public on-chain", (await stranger("GET", `/btc/orders?find=${"cd".repeat(32)}`)).status === 400);
    check("a short payment is reported", (await stranger("GET", `/btc/orders/${ord.body.id}`)).body.btc_received_sats === 90000);
    const seen = (await stranger("GET", `/btc/orders/${ord.body.id}`)).body;
    check("the time the payment was first seen is kept, with the Gateway order id", !!seen.btc_seen_at && seen.gateway_order_id === "gw1", seen);
    const again: any = await refreshBtcOrder(db, P, ord.body.id, async () => ({ txid: "cd".repeat(32), sats: 90000, confirmed: true }));
    check("a later refresh doesn't move the first-seen time", new Date(again.btc_seen_at).getTime() === new Date(seen.btc_seen_at).getTime(), again);
  } finally {
    globalThis.fetch = realFetch;
  }


  console.log("bitcoin from exchanges (relay addresses)");
  {
    // Its own client address, so the earlier orders don't use up the per-address order limit.
    const exPost = (b: unknown) => stranger("POST", "/btc/orders", b, { "x-real-ip": "10.0.0.2" });
    check("the config offers relay addresses with their minimum", (await stranger("GET", "/btc/config")).body.relay === true && (await stranger("GET", "/btc/config")).body.relay_min_sats === 30000);
    check("exchange donations need at least the relay minimum", (await exPost({ ...btc, sats: 26000, source: "exchange" })).status === 400);
    check("only the charity's owner sets its payout", (await donor("PUT", `/applications/${appId}/btc-payout`, { payout: "cbbtc" })).status === 404);
    check("the payout is usdc or cbbtc", (await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "eth" })).status === 400);
    check("the charity can choose cbBTC", (await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "cbbtc" })).body.btc_payout === "cbbtc");
    check("donors can see the choice", (await stranger("GET", "/charities")).body[0].btc_payout === "cbbtc");
    const ro = await exPost({ ...btc, sats: 40000, source: "exchange" });
    check("an exchange donation gets our own address with no deadline", ro.status === 200 && ro.body.mode === "relay" && ro.body.deposit_address.startsWith("bc1q") && ro.body.pay_by === null && ro.body.relay_stage === "waiting_payment" && ro.body.payout === "cbbtc", ro.body);
    const ro2 = await exPost({ ...btc, sats: 40000, source: "exchange" });
    check("every exchange donation gets a different address", ro2.body.deposit_address !== ro.body.deposit_address);
    check("a wallet donation still goes straight to Gateway", (await exPost({ ...btc, source: "wallet" })).body.mode === "direct" && btcCalls.at(-1).charity.btc_payout === "cbbtc");

    // Stand-ins for mempool.space and BOB Gateway.
    const net: { utxos: any[]; known: Set<string>; registerError: string | null; calls: string[]; registered: any[]; broadcasts: string[]; quoteError?: boolean } =
      { utxos: [], known: new Set(), registerError: null, calls: [], registered: [], broadcasts: [] };
    const gwAddr = bitcoin.p2tr(new Uint8Array(32).fill(9), undefined, bitcoin.NETWORK).address!;
    const realFetch = globalThis.fetch;
    let nOrders = 0;
    globalThis.fetch = (async (url: any, init?: any) => {
      const u = String(url);
      net.calls.push(`${init?.method ?? "GET"} ${u}`);
      const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
      const sum = net.utxos.reduce((s, x) => s + x.value, 0);
      if (/\/address\/[^/]+$/.test(u)) return json({ chain_stats: { funded_txo_sum: net.utxos.filter((x) => x.confirmed).reduce((s, x) => s + x.value, 0) }, mempool_stats: { funded_txo_sum: net.utxos.filter((x) => !x.confirmed).reduce((s, x) => s + x.value, 0) } });
      if (u.endsWith("/txs")) return json(net.utxos.map((x) => ({ txid: x.txid, vout: [{ scriptpubkey_address: ro.body.deposit_address }] })));
      if (u.endsWith("/utxo")) return json(net.utxos.map((x) => ({ txid: x.txid, vout: x.vout, value: x.value, status: { confirmed: x.confirmed } })));
      if (u.endsWith("/v1/fees/recommended")) return json({ fastestFee: 2 });
      if (/\/tx\/[0-9a-f]{64}\/status$/.test(u)) return net.known.has(u.split("/tx/")[1]!.slice(0, 64)) ? json({ confirmed: false }) : new Response("Transaction not found", { status: 404 });
      if (u.endsWith("/tx") && init?.method === "POST") { net.broadcasts.push(String(init.body)); return new Response("ab".repeat(32)); }
      if (u.includes("/v4/get-quote") && net.quoteError) return json({ error: "Route unavailable", code: "NO_ROUTE" }, 400);
      if (u.includes("/v4/get-quote")) {
        const q = new URL(u).searchParams;
        return json({ onramp: { inputAmount: { amount: q.get("amount"), usd: "17.70" }, outputAmount: { amount: String(Number(q.get("amount")) - 1000), usd: "17.25" } } });
      }
      if (u.includes("/v4/create-order")) return json({ onramp: { order_id: `gw-relay-${++nOrders}`, address: gwAddr, op_return_data: null } }, 201);
      if (u.includes("/v4/register-tx")) {
        net.registered.push(JSON.parse(init.body));
        return net.registerError ? json({ error: net.registerError }, 400) : json({ onramp: { txid: "x" } });
      }
      if (u.includes("/v4/get-order/")) return json({ srcInfo: { txHash: "ef".repeat(32) }, status: { inProgress: { refund_tx: null } } });
      return realFetch(url, init);
    }) as any;
    try {
      const id = ro.body.id;
      const get = async () => (await stranger("GET", `/btc/orders/${id}`)).body;
      let r: any = await relayStep(db, P, id);
      check("nothing paid yet: still waiting, nothing spent", r.status === "awaiting_payment" && r.relay_state === "waiting" && !net.registered.length, r);

      net.utxos = [{ txid: "11".repeat(32), vout: 1, value: 39_200, confirmed: false }];
      r = await relayStep(db, P, id);
      check("an unconfirmed payment is seen but not forwarded", r.status === "in_progress" && r.btc_received_sats === 39_200 && !r.gateway_order_id && !net.registered.length, r);
      await db.collection(P + "btc_orders").updateOne({ _id: id } as any, { $set: { updated_at: new Date(0) } });
      check("the donor sees it waiting for a confirmation", (await get()).relay_stage === "confirming");

      net.utxos[0].confirmed = true;
      r = await relayStep(db, P, id);
      const reg = net.registered.at(-1);
      check("once confirmed, its payment is registered with a fresh Gateway order", r.relay_state === "registered" && reg?.onramp?.order_id === "gw-relay-1" && reg.onramp.bitcoin_tx_hex === r.relay_tx_hex, { r, reg });
      const quoteCall = net.calls.find((c) => c.includes("/v4/get-quote"))!;
      check("the order is for what arrived, less this hop's fee, in the charity's payout token", quoteCall.includes(`amount=${r.forward_sats}`) && quoteCall.includes("dstToken=0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf") && quoteCall.includes("slippage=300") && quoteCall.includes(`recipient=${FWD}`) && quoteCall.includes(`refundAddress=${btc.refund_address}`), quoteCall);
      const tx = bitcoin.Transaction.fromRaw(hex.decode(r.relay_tx_hex));
      const out0 = tx.getOutput(0);
      check("the signed payment spends the donor's coins to Gateway's address, nothing else", tx.inputsLength === 1 && tx.outputsLength === 1 && bitcoin.Address(bitcoin.NETWORK).encode(bitcoin.OutScript.decode(out0.script!)) === gwAddr && Number(out0.amount) === r.forward_sats && tx.isFinal, { inputs: tx.inputsLength, outputs: tx.outputsLength });
      check("the hop costs only the network fee, at the current rate", r.relay_fee_sats === 39_200 - r.forward_sats && r.relay_fee_sats > 100 && r.relay_fee_sats < 400 && tx.vsize * 2 <= r.relay_fee_sats, { fee: r.relay_fee_sats, vsize: tx.vsize });
      {
        // The input's signature is valid for the donor's coin at the order's own address.
        const [sig, pubkey] = tx.getInput(0).finalScriptWitness!;
        const spk = bitcoin.p2wpkh(pubkey!, bitcoin.NETWORK);
        const digest = tx.preimageWitnessV0(0, bitcoin.OutScript.encode({ type: "pkh", hash: spk.hash! }), bitcoin.SigHash.ALL, 39_200n);
        const okSig = secp256k1.verify(sig!.slice(0, -1), digest, pubkey!, { prehash: false, format: "der" });
        check("it is signed by the key of the order's own address, and the signature verifies", spk.address === ro.body.deposit_address && okSig && sig!.at(-1) === 1, { addr: spk.address });
      }
      r = await refreshBtcOrder(db, P, id);
      check("then Gateway's status takes over, keeping the donor's own payment as theirs", r.status === "in_progress" && r.btc_txid === "11".repeat(32) && r.btc_received_sats === 39_200, r);
      check("a second sweep doesn't sign it again", (await relayStep(db, P, id)).relay_txid === r.relay_txid && net.registered.length === 1);

      // Gateway refusing a registration whose order has expired: start over, the coins never moved.
      const id2 = ro2.body.id;
      net.utxos = [{ txid: "22".repeat(32), vout: 0, value: 50_000, confirmed: true }];
      net.registerError = "Order expired";
      r = await relayStep(db, P, id2);
      check("an expired, unbroadcast attempt is dropped", r.relay_state === "waiting" && r.gateway_order_id === null && r.relay_attempts?.length === 1, r);
      net.registerError = null;
      r = await relayStep(db, P, id2);
      check("and the next sweep makes a new order and registers it", r.relay_state === "registered" && r.gateway_order_id === "gw-relay-3", r);

      // A registration error after Gateway did broadcast: treat it as registered.
      const ro3 = (await exPost({ ...btc, sats: 40000, source: "exchange" })).body;
      net.utxos = [{ txid: "33".repeat(32), vout: 0, value: 45_000, confirmed: true }];
      net.registerError = "timeout";
      r = await relayStep(db, P, ro3.id);
      check("a failed registration is kept signed, to retry", r.relay_state === "signed" && !!r.relay_error, r);
      net.known.add(r.relay_txid);
      r = await relayStep(db, P, ro3.id);
      check("and counts once the network has the transaction", r.relay_state === "registered", r);
      net.registerError = null;

      // Too little to convert: back to the donor.
      const ro4 = (await exPost({ ...btc, sats: 30000, source: "exchange" })).body;
      net.utxos = [{ txid: "44".repeat(32), vout: 0, value: 24_000, confirmed: true }];
      const before = net.registered.length;
      r = await relayStep(db, P, ro4.id);
      check("a payment below the minimum first waits for the donor to send the rest", r.relay_state === "waiting" && r.relay_short === true && !net.broadcasts.length, r);
      await db.collection(P + "btc_orders").updateOne({ _id: ro4.id } as any, { $set: { updated_at: new Date(0) } });
      check("and the donor is told it's below the minimum", (await stranger("GET", `/btc/orders/${ro4.id}`)).body.relay_stage === "below_minimum");
      await db.collection(P + "btc_orders").updateOne({ _id: ro4.id } as any, { $set: { btc_seen_at: new Date(Date.now() - 3 * 3_600_000) } });
      r = await relayStep(db, P, ro4.id);
      const back = bitcoin.Transaction.fromRaw(hex.decode(net.broadcasts.at(-1)!));
      check("a payment below Gateway's minimum is sent back to the refund address", r.status === "refunded" && r.relay_refund_sats > 23_000 && net.registered.length === before && bitcoin.Address(bitcoin.NETWORK).encode(bitcoin.OutScript.decode(back.getOutput(0).script!)) === btc.refund_address && Number(back.getOutput(0).amount) === r.relay_refund_sats, r);
      await db.collection(P + "btc_orders").updateOne({ _id: ro4.id } as any, { $set: { updated_at: new Date(0) } });
      check("and the donor is told so", (await stranger("GET", `/btc/orders/${ro4.id}`)).body.relay_refund_txid === r.relay_refund_txid);

      const ro5 = (await exPost({ ...btc, sats: 30000, source: "exchange" })).body;
      net.utxos = [{ txid: "55".repeat(32), vout: 0, value: 700, confirmed: true }];
      r = await relayStep(db, P, ro5.id);
      await db.collection(P + "btc_orders").updateOne({ _id: ro5.id } as any, { $set: { btc_seen_at: new Date(Date.now() - 3 * 3_600_000) } });
      r = await relayStep(db, P, ro5.id);
      check("dust is closed, not spent", r.status === "failed" && r.relay_note === "too_small_to_return" && net.broadcasts.length === 1, r);

      // More than Gateway takes in one order, or Gateway refusing for a day: back to the donor, never held.
      {
        const big = (await exPost({ ...btc, sats: 40000, source: "exchange" })).body;
        net.utxos = [{ txid: "61".repeat(32), vout: 0, value: 150_000_000, confirmed: true }];
        r = await relayStep(db, P, big.id);
        check("a payment above the per-order maximum is sent back", r.status === "refunded" && r.relay_note === "above_maximum", r);
        const stuck = (await exPost({ ...btc, sats: 40000, source: "exchange" })).body;
        net.utxos = [{ txid: "62".repeat(32), vout: 0, value: 60_000, confirmed: true }];
        net.quoteError = true;
        r = await relayStep(db, P, stuck.id).catch(() => null);
        const s1: any = await db.collection(P + "btc_orders").findOne({ _id: stuck.id } as any);
        check("a Gateway refusal is retried at first", s1.relay_state === "waiting" && !!s1.relay_error_since, s1);
        await db.collection(P + "btc_orders").updateOne({ _id: stuck.id } as any, { $set: { relay_error_since: new Date(Date.now() - 25 * 3_600_000) } });
        r = await relayStep(db, P, stuck.id);
        check("and after a day of refusals the Bitcoin goes back", r.status === "refunded" && r.relay_note === "gateway_unavailable", r);
        net.quoteError = false;
      }

      // Coins that arrive at a relay address after it is done with.
      const late = async (a: string) => (a === ro5.deposit_address ? [{ txid: "56".repeat(32), vout: 0, value: 40_000, confirmed: true }] : a === ro.body.deposit_address ? [{ txid: "57".repeat(32), vout: 1, value: 9_000, confirmed: true }] : []);
      // Our own forward of the first payment still looks unspent: it must never be "returned".
      const own = (a: string) => (a === ro.body.deposit_address ? [{ txid: "11".repeat(32), vout: 1, value: 39_200, confirmed: true }] : []);
      await db.collection(P + "btc_orders").updateMany({ _id: { $in: [ro.body.id, ro5.id] } } as any, { $set: { relay_registered_at: new Date(Date.now() - 7 * 3_600_000), updated_at: new Date(Date.now() - 7 * 3_600_000) } });
      const before0 = net.broadcasts.length;
      await relayLeftovers(db, P, own);
      check("coins our own forward spends are never returned", net.broadcasts.length === before0);
      await db.collection(P + "btc_orders").updateMany({ _id: { $in: [ro.body.id, ro5.id] } } as any, { $unset: { leftover_check_at: 1 } });
      await relayLeftovers(db, P, late);
      check("a closed (dust-only) relay address that gets more is reopened for the normal flow", ((await db.collection(P + "btc_orders").findOne({ _id: ro5.id } as any)) as any).relay_state === "waiting");
      const done1: any = await db.collection(P + "btc_orders").findOne({ _id: ro.body.id } as any);
      const back1 = bitcoin.Transaction.fromRaw(hex.decode(net.broadcasts.at(-1)!));
      check("an extra payment to a finished relay address goes back to the donor", done1.relay_leftovers?.length === 1 && bitcoin.Address(bitcoin.NETWORK).encode(bitcoin.OutScript.decode(back1.getOutput(0).script!)) === btc.refund_address && Number(back1.getOutput(0).amount) === done1.relay_leftovers[0].sats, done1.relay_leftovers);
      const sentBefore = net.broadcasts.length;
      await relayLeftovers(db, P, late);
      check("each finished address is checked once a day", net.broadcasts.length === sentBefore);
    } finally {
      globalThis.fetch = realFetch;
      await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "usdc" });
    }
  }

  console.log("donors and donations");
  check("no donor profile yet", (await donor("GET", "/donor/profile")).body === null);
  check("onboarding creates one", (await donor("POST", "/donor/profile", { display_name: "Dan", preferred_categories: ["health", "bogus"] })).status === 200);
  const prof = (await donor("GET", "/donor/profile")).body;
  check("unknown categories are dropped", prof.preferred_categories.join() === "health" && prof.total_donated === 0, prof);
  const gift = { charity_application_id: appId, from_address: "0x3333333333333333333333333333333333333333", token_address: ASSETS.USDC_ARB.address, amount_raw: "2500000", tx_hash: "0x" + "ab".repeat(32) };
  check("signed-out visitors can't record a donation", (await stranger("POST", "/donations", gift)).status === 401);
  check("unsupported tokens are refused", (await donor("POST", "/donations", { ...gift, token_address: WALLET })).status === 400);
  check("new gifts in the old Polygon tokens are refused", (await donor("POST", "/donations", { ...gift, token_address: ASSETS.USDC.address })).status === 400 && (await donor("POST", "/donations", { ...gift, token_address: ASSETS.C4C.address })).status === 400);
  const rec = await donor("POST", "/donations", gift);
  check("a donation is recorded as pending and checked at once", rec.status === 200 && rec.body.status === "pending" && checked.includes(rec.body.id), rec.body);
  const row = await db.collection<any>(P + "donations").findOne({ _id: rec.body.id });
  check("its wallet and amount come from the server", row.charity_wallet === WALLET && row.amount === 2.5, row);
  check("it is recorded on Arbitrum One", row.chain_id === 42161, row);
  check("the same transaction can't be recorded twice", (await donor("POST", "/donations", gift)).status === 409);
  check("pending gifts don't count anywhere yet", (await stranger("GET", `/charities/received?wallet=${WALLET}`)).body.count === 0);
  await db.collection(P + "donations").updateOne({ _id: rec.body.id }, { $set: { status: "confirmed" } });
  check("once confirmed, the charity's total shows it", (await stranger("GET", `/charities/received?wallet=${WALLET}`)).body.byToken[ASSETS.USDC_ARB.address] === 2.5);
  check("and the donor's total", (await donor("GET", "/donor/profile")).body.total_donated === 2.5);
  const stats = (await stranger("GET", "/stats")).body;
  check("and the homepage stats", stats.charities === 1 && stats.donations_confirmed === 1 && stats.granted_usd === 2.5, stats);


  console.log("charity bitcoin vaults and alerts");
  {
    // The charity's 12 words become this key in its browser; only the account xpub reaches the server.
    const root = HDKey.fromMasterSeed(new Uint8Array(32).fill(21));
    const acct = root.derive(vc.VAULT_ACCOUNT_PATH);
    const fp = vc.fingerprintHex(root);
    check("Bitcoin payout needs a vault first", (await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "btc" })).status === 409);
    check("a private key is refused as the vault key", (await charity("PUT", `/applications/${appId}/btc-vault`, { xpub: acct.privateExtendedKey, fingerprint: fp })).status === 400);
    check("only the charity's owner sets up its vault", (await donor("PUT", `/applications/${appId}/btc-vault`, { xpub: acct.publicExtendedKey, fingerprint: fp })).status === 404);
    check("the charity sets up its vault with its public key", (await charity("PUT", `/applications/${appId}/btc-vault`, { xpub: acct.publicExtendedKey, fingerprint: fp })).status === 200);
    check("then it can choose to receive Bitcoin", (await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "btc" })).body.btc_payout === "btc");
    const pub = (await stranger("GET", "/charities")).body[0];
    check("donors see it takes Bitcoin, never its key", pub.btc_payout === "btc" && pub.btc_vault === true && !JSON.stringify(pub).includes("xpub"), pub);
    check("the config says vaults are on", (await stranger("GET", "/btc/config")).body.vault === true);

    const vo = await stranger("POST", "/btc/orders", { charity_application_id: appId, sats: 50_000, source: "exchange" }, { "x-real-ip": "10.0.0.3" });
    const platformXpub = COSIGNER.derive(vc.VAULT_ACCOUNT_PATH).publicExtendedKey;
    const script1 = vc.vaultScript(vc.vaultKeys(acct.publicExtendedKey, platformXpub, 1));
    check("a donation to it gets the charity's own vault address: any amount, no deadline, no refund address", vo.status === 200 && vo.body.mode === "vault" && vo.body.payout === "btc" && vo.body.pay_by === null && vo.body.deposit_address === vc.vaultAddress(script1) && vo.body.deposit_address.startsWith("bc1q") && vo.body.deposit_address.length === 62, vo.body);
    check("a vault gift below 0.0001 BTC is refused (claiming it would cost much of its value)", (await stranger("POST", "/btc/orders", { charity_application_id: appId, sats: 5_000 }, { "x-real-ip": "10.0.0.6" })).status === 400);
    const vo2 = (await stranger("POST", "/btc/orders", { charity_application_id: appId, sats: 20_000 }, { "x-real-ip": "10.0.0.3" })).body;
    const other = root.derive("m/48'/0'/0'/3'");
    check("once addresses exist, the vault key can't be replaced", (await charity("PUT", `/applications/${appId}/btc-vault`, { xpub: other.publicExtendedKey, fingerprint: fp })).status === 409);
    {
      // A vault address never closes: unpaid past 30 days it is still watched (daily), not failed.
      const old = (await stranger("POST", "/btc/orders", { charity_application_id: appId, sats: 20_000 }, { "x-real-ip": "10.0.0.4" })).body;
      await db.collection(P + "btc_orders").updateOne({ _id: old.id } as any, { $set: { created_at: new Date(Date.now() - 40 * 24 * 3_600_000), updated_at: new Date(Date.now() - 2 * 24 * 3_600_000) } });
      await sweepBtc(db, P);
      const after: any = await db.collection(P + "btc_orders").findOne({ _id: old.id } as any);
      check("an old unpaid vault address is still watched, never closed", after.status === "awaiting_payment" && Date.now() - new Date(after.updated_at).getTime() < 60_000, after);
      check("and next looked at in a day", new Date(after.next_check_at).getTime() - Date.now() > 23 * 3_600_000, after);
      await sweepBtc(db, P);
      check("so the next pass skips it", new Date((await db.collection(P + "btc_orders").findOne({ _id: old.id } as any) as any).updated_at).getTime() === new Date(after.updated_at).getTime());
      // 250 dormant addresses can't crowd out a new order.
      await db.collection(P + "btc_orders").insertMany(Array.from({ length: 250 }, (_, i) => ({ _id: `dormant_${i}`, mode: "vault", status: "awaiting_payment", deposit_address: old.deposit_address, created_at: new Date(Date.now() - 40 * 24 * 3_600_000), updated_at: new Date(0), next_check_at: new Date(Date.now() + 3_600_000) })) as any);
      const fresh = (await stranger("POST", "/btc/orders", { charity_application_id: appId, sats: 20_000 }, { "x-real-ip": "10.0.0.5" })).body;
      await db.collection(P + "btc_orders").updateOne({ _id: fresh.id } as any, { $set: { updated_at: new Date(1) } });
      await sweepBtc(db, P);
      check("dormant addresses don't crowd out a new order", new Date((await db.collection(P + "btc_orders").findOne({ _id: fresh.id } as any) as any).updated_at).getTime() > 1_000);
      await db.collection(P + "btc_orders").deleteMany({ _id: { $regex: "^dormant_" } } as any);
    }
    check("each donation gets the next address", vo2.deposit_address === vc.vaultAddress(vc.vaultScript(vc.vaultKeys(acct.publicExtendedKey, platformXpub, 2))));

    let r: any = await refreshBtcOrder(db, P, vo.body.id, async () => ({ txid: "a1".repeat(32), sats: 61_000, confirmed: false }));
    check("an unconfirmed payment is seen, not yet counted", r.status === "in_progress" && (await db.collection(P + "donations").countDocuments({ source: "btc_vault" })) === 0, r);
    r = await refreshBtcOrder(db, P, vo.body.id, async () => ({ txid: "a1".repeat(32), sats: 61_000, confirmed: true }));
    const gift: any = await db.collection(P + "donations").findOne({ source: "btc_vault" });
    check("once confirmed it is the charity's gift: 97.5% of what arrived, the fee owed at claim", r.status === "donated" && gift.symbol === "BTC" && gift.amount_raw === "59475" && gift.platform_fee_raw === "1525" && gift.sats === 61_000, { r, gift });
    await refreshBtcOrder(db, P, vo.body.id, async () => ({ txid: "a1".repeat(32), sats: 61_000, confirmed: true }));
    check("and is recorded once", (await db.collection(P + "donations").countDocuments({ source: "btc_vault" })) === 1);
    {
      // A second gift to the same (permanent) address is recorded too, once, for its own amount.
      const more = async () => ({ txid: "a2".repeat(32), sats: 90_000, confirmed: true });
      await vaultLateGifts(db, P, more);
      await db.collection(P + "btc_orders").updateOne({ _id: vo.body.id } as any, { $unset: { late_check_at: 1 } });
      await vaultLateGifts(db, P, more);
      const gifts: any[] = await db.collection(P + "donations").find({ source: "btc_vault" }).sort({ confirmed_at: 1 }).toArray();
      check("a later gift to the same vault address is recorded once, for the new amount", gifts.length === 2 && gifts[1].sats === 29_000 && gifts[1].amount_raw === "28275", gifts.map((g) => g.sats));
      await db.collection(P + "donations").deleteOne({ _id: gifts[1]._id });
      await db.collection(P + "btc_orders").updateOne({ _id: vo.body.id } as any, { $set: { recorded_sats: 61_000, btc_received_sats: 61_000 } });
    }

    // Alerts
    await db.collection(P + "settings").updateOne({ _id: "alerts" } as any, { $set: { since: new Date(0) } }, { upsert: true });
    await alertNewDonations(db, P);
    let al = (await charity("GET", "/alerts")).body;
    check("the charity is alerted to the new donation", al.unread >= 1 && al.alerts.some((a: any) => a.kind === "donation_received" && a.title.includes("0.00059475 BTC")), al);
    await alertNewDonations(db, P);
    check("once", (await charity("GET", "/alerts")).body.alerts.filter((a: any) => a.title.includes("0.00059475 BTC")).length === 1);
    check("nobody else sees it", (await donor("GET", "/alerts")).body.alerts.length === 0);
    check("signed-out visitors can't read alerts", (await stranger("GET", "/alerts")).status === 401);
    const mails: [string, string][] = [];
    check("alerts are emailed to the charity's contact", (await sendPendingAlertEmails(db, P, async (to, subject) => { mails.push([to, subject]); })) >= 1 && mails.some(([to, sub]) => to === "ana@example.org" && sub.includes("BTC")), mails);
    check("and only once", (await sendPendingAlertEmails(db, P, async (to, subject) => { mails.push([to, subject]); })) === 0);
    check("marking read clears the count", (await charity("POST", "/alerts/read", {})).body.ok && (await charity("GET", "/alerts")).body.unread === 0);
    check("the charity can turn alert emails off", (await charity("PUT", `/applications/${appId}/alert-email`, { email: false })).body.alert_email === false);

    // The vault on the dashboard
    vaultNet.set(vo.body.deposit_address, [{ txid: "a1".repeat(32), vout: 0, value: 61_000, confirmed: true, height: 929_000 }]);
    const st = (await charity("GET", `/applications/${appId}/btc-vault`)).body;
    check("the dashboard shows the vault: claimable, fee, when the charity could move it alone, and its descriptor", st.claimable_sats === 61_000 && st.platform_fee_sats === 1525 && st.coins[0].recoverable_at_height === 929_000 + 52_560 - 1 && st.treasury_address === TREASURY && st.descriptor.startsWith("wsh(or_d(multi(2,[") && /#[a-z0-9]{8}$/.test(st.descriptor), st);
    check("nobody else can read it", (await donor("GET", `/applications/${appId}/btc-vault`)).status === 404);

    console.log("charity USDC claims");
    delete process.env.C4C_CHARITY_CLAIMS;
    check("USDC claims are off until CharityClaims is configured", (await charity("GET", `/applications/${appId}/usdc-gifts`)).body.enabled === false);
    process.env.C4C_CHARITY_CLAIMS = "0x" + "c1".repeat(20);
    await db.collection(P + "donations").insertOne({ _id: "e2e-gift-1", charity_application_id: appId, charity_wallet: WALLET, status: "confirmed", claim_gift_id: "7", claim_state: "claimed", amount: 5, amount_raw: "5000000", tx_hash: "0x" + "e7".repeat(32), token_address: ASSETS.USDC_ARB.address, created_at: new Date() } as any);
    const ug = (await charity("GET", `/applications/${appId}/usdc-gifts`)).body;
    check("the charity sees its USDC gifts and their state", ug.enabled === true && ug.gifts.length === 1 && ug.gifts[0].gift_id === "7" && ug.gifts[0].state === "claimed", ug);
    check("on Arbitrum, with its fee terms and lock", ug.chain_id === 42161 && ug.terms?.fee_bps === 250 && ug.terms?.discount_fee_bps === 200, ug);
    check("nobody else can list them", (await donor("GET", `/applications/${appId}/usdc-gifts`)).status === 404);
    const st0 = (await stranger("GET", "/stats")).body;
    await db.collection(P + "donations").updateOne({ _id: "e2e-gift-1" } as any, { $set: { claim_state: "waiting", claim_gift_id: "999999999" } });
    const st1 = (await stranger("GET", "/stats")).body;
    check("a gift still waiting isn't counted as granted", st1.granted_usd === st0.granted_usd - 5, { st0, st1 });
    console.log("gasless USDC claims");
    const sig = "0x" + "ab".repeat(65);
    const okClaim = { ids: ["999999999"], to: WALLET, deadline: String(Math.floor(Date.now() / 1000) + 3600), signature: sig };
    process.env.C4C_KEEPER_KEY = ""; // (delete doesn't clear a variable Bun loaded from the environment)
    const off = await charity("POST", `/applications/${appId}/usdc-gifts/claim`, okClaim);
    check("without a keeper, gasless claims are off", off.status === 503, off);
    process.env.C4C_KEEPER_KEY = "0x" + "11".repeat(32);
    check("nobody else can claim for the charity", (await donor("POST", `/applications/${appId}/usdc-gifts/claim`, okClaim)).status === 404);
    check("gifts that aren't the charity's are refused before any gas is spent", (await charity("POST", `/applications/${appId}/usdc-gifts/claim`, { ...okClaim, ids: ["12345"] })).status === 400 && claimCalls.length === 0);
    check("a missing signature is refused", (await charity("POST", `/applications/${appId}/usdc-gifts/claim`, { ...okClaim, signature: "0x" })).status === 400);
    const cl = await charity("POST", `/applications/${appId}/usdc-gifts/claim`, okClaim);
    check("a signed claim is submitted for the charity's own wallet", cl.status === 200 && claimCalls.length === 1 && claimCalls[0].charity === WALLET.toLowerCase() && claimCalls[0].ids[0] === "999999999" && claimCalls[0].signature === sig, { cl: cl.body, claimCalls });
    check("and the gift is marked claimed", (await db.collection<any>(P + "donations").findOne({ _id: "e2e-gift-1" } as any))?.claim_state === "claimed");
    check("and the charity is told what it received", (await charity("GET", "/alerts")).body.alerts.some((a: any) => a.kind === "usdc_claimed" && a.title === "Claimed: $4.88 USDC"));

    console.log("USDC claim alerts and reminders");
    const day = 24 * 3_600_000;
    const usdcGift = (id: string, ageDays: number, amount: number) => ({
      _id: id, charity_application_id: appId, charity_wallet: WALLET, status: "confirmed", claim_gift_id: id.replace(/\D/g, "") || "1", claim_state: "waiting",
      symbol: "USDC", amount, amount_raw: String(amount * 1e6), token_address: ASSETS.USDC_ARB.address, chain_id: 42161,
      tx_hash: "0x" + id.padStart(64, "0").slice(-64).replace(/[^0-9a-f]/g, "a"), created_at: new Date(Date.now() - ageDays * day), confirmed_at: new Date(),
    });
    await db.collection(P + "donations").insertMany([usdcGift("e2e-usdc-10", 10, 20), usdcGift("e2e-usdc-340", 340, 7)] as any);
    await alertNewDonations(db, P);
    const al2 = (await charity("GET", "/alerts")).body.alerts;
    check("a USDC gift's alert says it's waiting to be claimed", al2.some((a: any) => a.title === "New donation to claim: $20.00 USDC" && a.body.includes("claim it from your dashboard")), al2.map((a: any) => a.title));
    const noSync = async (_d: any, rows: any[]) => rows; // the chain says they're still waiting
    process.env.C4C_CHARITY_CLAIMS = "0x" + "c1".repeat(20);
    const sent = await usdcClaimReminders(db, P, noSync as any);
    const al3 = (await charity("GET", "/alerts")).body.alerts;
    check("a weekly reminder totals what's waiting", al3.some((a: any) => a.kind === "usdc_claim_reminder" && a.title === "$27.00 USDC is waiting for you to claim"), al3.map((a: any) => a.title));
    check("a gift near its one-year mark gets a warning", al3.some((a: any) => a.kind === "usdc_reclaim_warning" && a.title.startsWith("Claim $7.00 USDC before")), al3.map((a: any) => a.title));
    check("the 10-day-old gift gets no warning yet", !al3.some((a: any) => a.kind === "usdc_reclaim_warning" && a.title.includes("$20.00")));
    check("reminders aren't repeated in the same week", sent === 2 && (await usdcClaimReminders(db, P, noSync as any)) === 0);
    const claimedOnChain = async (_d: any, rows: any[]) => rows.map((r) => Object.assign(r, { claim_state: "claimed" }));
    await db.collection(P + "alerts").deleteMany({ kind: { $in: ["usdc_claim_reminder", "usdc_reclaim_warning"] } } as any);
    check("gifts already claimed on-chain get no reminder", (await usdcClaimReminders(db, P, claimedOnChain as any)) === 0);
    await db.collection(P + "donations").deleteMany({ _id: { $in: ["e2e-usdc-10", "e2e-usdc-340"] } } as any);
    process.env.C4C_KEEPER_KEY = ""; // (delete doesn't clear a variable Bun loaded from the environment)
    await db.collection(P + "donations").deleteOne({ _id: "e2e-gift-1" } as any);
    delete process.env.C4C_CHARITY_CLAIMS;

    // Claiming, as the charity's browser does it.
    const coin = { txid: "a1".repeat(32), vout: 0, value: 61_000, script: script1 };
    const dest = bitcoin.p2wpkh(root.derive("m/84'/0'/0'/0/0").publicKey!, bitcoin.NETWORK).address!;
    const claimFor = (outputs: { address: string; amount: number }[], signer = acct.deriveChild(0).deriveChild(1)) => {
      const tx = vc.vaultSpend([coin], outputs);
      return { inputs: [{ txid: coin.txid, vout: coin.vout }], outputs, sigs: [hex.encode(vc.signDigest(signer.privateKey!, vc.spendDigest(tx, 0, coin)))] };
    };
    const fee = vc.platformFee(61_000);
    check("a claim that skips the platform fee isn't co-signed", (await charity("POST", `/applications/${appId}/btc-vault/claim`, claimFor([{ address: dest, amount: 60_500 }]))).status === 400 && !vaultSent.length);
    check("nor one signed with the wrong key", (await charity("POST", `/applications/${appId}/btc-vault/claim`, claimFor([{ address: dest, amount: 59_000 }, { address: TREASURY, amount: fee }], acct.deriveChild(1).deriveChild(1)))).status === 400 && !vaultSent.length);
    check("nor one for coins that aren't in the vault", (await charity("POST", `/applications/${appId}/btc-vault/claim`, { ...claimFor([{ address: dest, amount: 59_000 }, { address: TREASURY, amount: fee }]), inputs: [{ txid: "b2".repeat(32), vout: 0 }] })).status === 400);
    check("nobody else can claim", (await donor("POST", `/applications/${appId}/btc-vault/claim`, claimFor([{ address: dest, amount: 59_000 }, { address: TREASURY, amount: fee }]))).status === 404);
    const ok = await charity("POST", `/applications/${appId}/btc-vault/claim`, claimFor([{ address: dest, amount: 59_000 }, { address: TREASURY, amount: fee }]));
    check("a claim paying the fee is co-signed and sent", ok.status === 200 && vaultSent.length === 1 && ok.body.platform_fee_sats === fee && ok.body.miner_fee_sats === 61_000 - 59_000 - fee, ok.body);
    {
      const tx = bitcoin.Transaction.fromRaw(hex.decode(vaultSent[0]!), { allowUnknownInputs: true });
      const w = tx.getInput(0).finalScriptWitness!;
      const k = vc.vaultKeys(acct.publicExtendedKey, platformXpub, 1);
      const unsigned = vc.vaultSpend([coin], [{ address: dest, amount: 59_000 }, { address: TREASURY, amount: fee }]);
      const d = vc.spendDigest(unsigned, 0, coin);
      check("its witness is dummy, charity signature, platform signature, script, and both signatures verify", w.length === 4 && w[0]!.length === 0 && vc.verifySig(w[1]!, d, k.c) && vc.verifySig(w[2]!, d, k.p) && hex.encode(w[3]!) === hex.encode(script1) && tx.id === ok.body.txid);
      check("it pays exactly what the charity asked", tx.outputsLength === 2 && Number(tx.getOutput(0).amount) === 59_000 && Number(tx.getOutput(1).amount) === fee);
    }
    check("the charity is alerted that its claim went out", (await charity("GET", "/alerts")).body.alerts.some((a: any) => a.kind === "vault_claim_sent" && a.body.includes(ok.body.txid)));

    // The charity's own way out after a year, without the platform: structure of the spend its key signs.
    {
      const rec = vc.vaultSpend([coin], [{ address: dest, amount: 60_000 }], true);
      const sigR = vc.signDigest(acct.deriveChild(1).deriveChild(1).privateKey!, vc.spendDigest(rec, 0, coin));
      const done = vc.finalize(rec, [vc.recoveryWitness(sigR, script1)]);
      const t = bitcoin.Transaction.fromRaw(hex.decode(done.hex), { allowUnknownInputs: true });
      const w = t.getInput(0).finalScriptWitness!;
      check("the recovery spend waits 52,560 blocks and needs only the charity's recovery key", t.version === 2 && t.getInput(0).sequence === 52_560 && w.length === 5 && w.slice(1, 4).every((x) => x.length === 0) && vc.verifySig(w[0]!, vc.spendDigest(rec, 0, coin), vc.vaultKeys(acct.publicExtendedKey, platformXpub, 1).r));
    }

    // Weekly reminder for Bitcoin left unclaimed.
    await db.collection(P + "btc_orders").updateOne({ _id: vo2.id } as any, { $set: { status: "donated", btc_received_sats: 20_000, created_at: new Date(Date.now() - 8 * 24 * 3_600_000) } });
    await vaultReminders(db, P);
    await vaultReminders(db, P);
    check("unclaimed Bitcoin gets one reminder a week", (await charity("GET", "/alerts")).body.alerts.filter((a: any) => a.kind === "vault_claim_reminder").length === 1);

    await db.collection(P + "donations").deleteMany({ source: "btc_vault" });
    await charity("PUT", `/applications/${appId}/btc-payout`, { payout: "usdc" });
  }

  console.log("designated admin");
  const boss = browser();
  const bossUp = await boss("POST", "/auth/signup", { email: "boss@example.org", password: "secret4", contact_name: "Boss" });
  check("the owner's email is an admin from sign-up", bossUp.body.user?.roles?.includes("admin"), bossUp.body);
  check("and can open the admin list", (await boss("GET", "/admin/applications")).status === 200);
  check("other new accounts are not admins", !(await donor("GET", "/auth/me")).body.user.roles.includes("admin"));

  console.log("sign out");
  await donor("POST", "/auth/signout", {});
  check("signing out ends the session", (await donor("GET", "/auth/me")).body.user === null);

  console.log("donation checker against Polygon");
  const call = async (method: string, params: unknown[]) => ((await (await fetch(polygonRpc(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as any).result;
  const head = parseInt(await call("eth_blockNumber", []), 16);
  const logs = await call("eth_getLogs", [{ address: ASSETS.USDC.address, fromBlock: "0x" + (head - 60).toString(16), toBlock: "0x" + (head - 30).toString(16), topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"] }]);
  const log = logs.find((l: any) => BigInt(l.data) > 0n);
  check("found a real USDC transfer to test with", !!log, logs?.length);
  const real = { tx_hash: log.transactionHash, token_address: ASSETS.USDC.address, from_address: "0x" + log.topics[1].slice(-40), charity_wallet: "0x" + log.topics[2].slice(-40), amount_raw: BigInt(log.data).toString() };
  check("a matching transfer is confirmed", (await evaluate(real)).outcome === "confirmed");
  check("a different amount is failed", (await evaluate({ ...real, amount_raw: (BigInt(real.amount_raw) + 1n).toString() })).outcome === "failed");
  check("a different sender is failed", (await evaluate({ ...real, from_address: WALLET })).outcome === "failed");
  check("an unknown transaction stays pending", (await evaluate({ ...real, tx_hash: "0x" + "00".repeat(32) })).outcome === "pending");

  console.log("donations through the fee router");
  const ROUTER = "0x0c7401acdde45f81060c6b9e5bf8b0db21dae15d";
  const pad = (a: string) => "0x" + a.slice(2).padStart(64, "0");
  const words = (...n: bigint[]) => "0x" + n.map((x) => x.toString(16).padStart(64, "0")).join("");
  const claim = { tx_hash: "0x" + "cd".repeat(32), token_address: ASSETS.USDC.address, from_address: "0x3333333333333333333333333333333333333333", charity_wallet: WALLET, amount_raw: "100000000" };
  const viaRouter = { status: "0x1", blockNumber: "0x1", logs: [
    { address: ASSETS.USDC.address, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", pad(claim.from_address), pad(WALLET)], data: words(98_000000n) },
    { address: ROUTER, topics: ["0x80fdd56ba503d0adbbfe7f1998c4854a46a2f6cc83e4303be59a7b6e4973fec8", pad(claim.from_address), pad(WALLET), "0x" + "00".repeat(32)], data: words(100_000000n, 98_000000n, 2_000000n) },
  ] };
  check("a router donation counts for its full amount", receiptPays(viaRouter, claim, ROUTER));
  check("the same event from another contract doesn't", !receiptPays(viaRouter, claim, "0x" + "99".repeat(20)));
  check("nor for a different charity", !receiptPays(viaRouter, { ...claim, charity_wallet: "0x" + "22".repeat(20) }, ROUTER));
  check("nor when the donor differs", !receiptPays(viaRouter, { ...claim, from_address: "0x" + "44".repeat(20) }, ROUTER));
  check("nor for C4C, which never goes through the router", !receiptPays(viaRouter, { ...claim, token_address: ASSETS.C4C.address }, ROUTER));
  check("the 98% transfer alone doesn't pass for 100", !receiptPays({ ...viaRouter, logs: [viaRouter.logs[0]!] }, claim, ROUTER));

  console.log("gifts that wait in CharityClaims");
  const CLAIMS = "0x" + "c1".repeat(20);
  const claimArb = { ...claim, token_address: ASSETS.USDC_ARB.address, chain_id: 42161 };
  const viaClaims = { status: "0x1", blockNumber: "0x1", logs: [
    { address: ASSETS.USDC_ARB.address, topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", pad(claim.from_address), pad(CLAIMS)], data: words(100_000000n) },
    { address: CLAIMS, topics: ["0x072e7ce99ebf8beff9f11a8b34125e424838d32849c4ccb06fc12b9e462844f7", words(42n), pad(claim.from_address), pad(WALLET)], data: "0x" + "00".repeat(32) + words(100_000000n, 250n).slice(2) },
  ] };
  const m = matchReceipt(viaClaims, claimArb, "", CLAIMS);
  check("a CharityClaims gift counts for its full amount and gives its id", m.ok && (m as any).giftId === "42", m);
  check("not when CharityClaims isn't configured", !receiptPays(viaClaims, claimArb, "", ""));
  check("not from another contract", !receiptPays(viaClaims, claimArb, "", "0x" + "99".repeat(20)));
  check("not for a different charity", !receiptPays(viaClaims, { ...claimArb, charity_wallet: "0x" + "22".repeat(20) }, "", CLAIMS));
  check("not when the donor differs", !receiptPays(viaClaims, { ...claimArb, from_address: "0x" + "44".repeat(20) }, "", CLAIMS));
  check("not for another amount", !receiptPays(viaClaims, { ...claimArb, amount_raw: "99000000" }, "", CLAIMS));
  check("not for C4C", !receiptPays(viaClaims, { ...claimArb, token_address: ASSETS.C4C_ARB.address }, "", CLAIMS));
  check("not for Polygon USDC", !receiptPays(viaClaims, { ...claimArb, token_address: ASSETS.USDC.address }, "", CLAIMS));
  check("the transfer into CharityClaims alone doesn't pass", !receiptPays({ ...viaClaims, logs: [viaClaims.logs[0]!] }, claimArb, "", CLAIMS));

  console.log("charity checks: IRS, names, wallet proof, wallet change");
  await donor("POST", "/auth/signin", { email: "dan@example.org", password: "secret2" }); // signed out by an earlier test
  {
    const ck = (await charity("GET", `/applications/${appId}/checks`)).body;
    const by = (k: string) => ck.checks.find((x: any) => x.key === k);
    check("the checklist shows the IRS listing and the name match", by("irs").ok && by("irs").detail.includes("Clean Water Test") && by("name").ok && by("kyb").ok, ck);
    check("nobody else can read it", (await donor("GET", `/applications/${appId}/checks`)).status === 404);

    const rep2 = browser();
    await rep2("POST", "/auth/signup", { email: "kim@gmail.com", password: "secret9", contact_name: "Kim" });
    const key = generatePrivateKey(), acct = privateKeyToAccount(key);
    const form2 = { ...form, organization_name: "Hope Shelter", contact_email: "kim@gmail.com", wallet_address: acct.address, tax_id: "11-1111111" };
    const app2: string = (await rep2("POST", "/applications", form2)).body.id;
    const sig = await acct.signMessage({ message: ownershipMessage("n1") });
    const other = privateKeyToAccount(generatePrivateKey());
    const bad = await rep2("POST", `/applications/${app2}/wallet-proof`, { nonce: "n1", signature: await other.signMessage({ message: ownershipMessage("n1") }) });
    check("a wallet proof from another wallet is refused, with the reason", bad.status === 400 && bad.body.error.includes(acct.address.toLowerCase()), bad.body);
    check("only the application's owner can send a proof", (await donor("POST", `/applications/${app2}/wallet-proof`, { nonce: "n1", signature: sig })).status === 404);
    const good = await rep2("POST", `/applications/${app2}/wallet-proof`, { nonce: "n1", signature: sig });
    check("the payout wallet's own proof is recorded for that application", good.status === 200 && walletProofs.at(-1).id === app2 && walletProofs.at(-1).wallet === acct.address.toLowerCase(), { good: good.body, last: walletProofs.at(-1) });
    check("the owner gets a KYB token through the server", (await rep2("POST", `/applications/${app2}/kyb-token`, {})).body.token === "kyb-" + app2);
    check("nobody else does", (await donor("POST", `/applications/${app2}/kyb-token`, {})).status === 404);
    let ck2 = (await rep2("GET", `/applications/${app2}/checks`)).body;
    check("a personal email is flagged (advice, not a blocker)", ck2.checks.some((x: any) => x.key === "email" && !x.ok && x.kind === "advice" && x.detail.includes("gmail.com")), ck2);
    check("an EIN the IRS doesn't list is flagged", ck2.checks.some((x: any) => x.key === "irs" && !x.ok && x.detail.includes("11-1111111".replace("-", "")) || x.key === "irs" && !x.ok), ck2);
    const early2 = await admin("POST", `/admin/applications/${app2}/status`, { status: "approved" });
    check("approval is refused while KYB is missing, and says why", early2.status === 409 && early2.body.error.includes("business verification"), early2.body);
    verified.add(app2);
    kybCompany.set(app2, "Totally Different LLC");
    const review = await admin("POST", `/admin/applications/${app2}/status`, { status: "approved" });
    check("with KYB done, an unlisted EIN and a name mismatch still need a written reason", review.status === 409 && review.body.blockers.review.length === 2, review.body);
    check("a short reason isn't enough", (await admin("POST", `/admin/applications/${app2}/status`, { status: "approved", override_reason: "ok" })).status === 409);
    const forced = await admin("POST", `/admin/applications/${app2}/status`, { status: "approved", override_reason: "Checked state charity register: registered 2019, DBA of Totally Different LLC." });
    const a2 = await db.collection<any>(P + "charity_applications").findOne({ _id: app2 });
    check("with a reason it's approved, and the reason is kept with what was overridden", forced.status === 200 && a2.approval_override.reason.includes("register") && a2.approval_override.checks.map((x: any) => x.key).sort().join() === "irs,name", a2.approval_override);
    const adm = (await admin("GET", `/admin/checks?ids=${app2},${appId}`)).body;
    check("the review list returns checks for each application", adm.length === 2 && adm.every((r: any) => Array.isArray(r.checks)), adm);
    check("non-admins can't read it", (await donor("GET", `/admin/checks?ids=${app2}`)).status === 403);

    const next = privateKeyToAccount(generatePrivateKey());
    check("a new payout wallet must sign for itself", (await rep2("POST", `/applications/${app2}/wallet-change`, { wallet: next.address, nonce: "n2", signature: sig })).status === 400);
    const nsig = await next.signMessage({ message: ownershipMessage("n2") });
    const req = await rep2("POST", `/applications/${app2}/wallet-change`, { wallet: next.address, nonce: "n2", signature: nsig });
    check("the charity requests a new payout wallet", req.status === 200 && req.body.pending_wallet === next.address.toLowerCase(), req.body);
    check("it doesn't switch until a reviewer approves", (await db.collection<any>(P + "charity_applications").findOne({ _id: app2 })).wallet_address === acct.address.toLowerCase());
    check("and its checklist shows the pending change", (await rep2("GET", `/applications/${app2}/checks`)).body.pending_wallet === next.address.toLowerCase());
    check("only admins approve it", (await rep2("POST", `/admin/applications/${app2}/wallet-change`, { approve: true })).status === 403);
    const sw = await admin("POST", `/admin/applications/${app2}/wallet-change`, { approve: true, reason: "Confirmed by phone with the director." });
    const a3 = await db.collection<any>(P + "charity_applications").findOne({ _id: app2 });
    check("approved: the new wallet pays out, the old one is kept in the history", sw.status === 200 && a3.wallet_address === next.address.toLowerCase() && a3.wallet_history[0].from === acct.address.toLowerCase() && !a3.pending_wallet, a3);
    check("its proof is recorded with the verification service", walletProofs.at(-1).wallet === next.address.toLowerCase());
    check("Bitcoin payouts on Base move to the new wallet", baseVerified.some(([w, v]) => w.toLowerCase() === next.address.toLowerCase() && v) && baseVerified.some(([w, v]) => w.toLowerCase() === acct.address.toLowerCase() && !v), baseVerified);

    // A gift made to the old wallet is still claimed by the old wallet.
    process.env.C4C_CHARITY_CLAIMS = "0x" + "c1".repeat(20);
    process.env.C4C_KEEPER_KEY = "0x" + "11".repeat(32);
    await db.collection(P + "donations").insertOne({ _id: "e2e-old-wallet-gift", charity_application_id: app2, charity_wallet: acct.address.toLowerCase(), status: "confirmed", claim_gift_id: "77", claim_state: "claimed", amount: 3, amount_raw: "3000000", tx_hash: "0x" + "77".repeat(32), token_address: ASSETS.USDC_ARB.address, created_at: new Date() } as any);
    const ug = (await rep2("GET", `/applications/${app2}/usdc-gifts`)).body;
    check("the claim list names both wallets and each gift's wallet", ug.wallets.length === 2 && ug.gifts[0].charity_wallet === acct.address.toLowerCase(), ug);
    const before = claimCalls.length;
    const deadline = String(Math.floor(Date.now() / 1000) + 3600);
    await rep2("POST", `/applications/${app2}/usdc-gifts/claim`, { ids: ["77"], to: acct.address, deadline, signature: "0x" + "ab".repeat(65), charity: acct.address });
    check("an old-wallet gift is claimed as the old wallet", claimCalls.length === before + 1 && claimCalls.at(-1).charity === acct.address.toLowerCase(), claimCalls.at(-1));
    check("a wallet that was never theirs is refused", (await rep2("POST", `/applications/${app2}/usdc-gifts/claim`, { ids: ["77"], to: acct.address, deadline, signature: "0x" + "ab".repeat(65), charity: other.address })).status === 400);
    process.env.C4C_KEEPER_KEY = "";
    delete process.env.C4C_CHARITY_CLAIMS;
    await db.collection(P + "charity_applications").updateOne({ _id: app2 }, { $set: { status: "rejected" } });
  }

  console.log(`\n${passed} checks passed`);
} finally {
  for (const c of await db.listCollections({ name: { $regex: `^${P}` } }, { nameOnly: true }).toArray()) await db.collection(c.name).drop();
  await mongo.close();
}
