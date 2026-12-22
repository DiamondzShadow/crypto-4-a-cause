// Charity Bitcoin vaults, server side (rules in vaultCore.ts). A donor pays the donation's own address from any
// wallet, exchange or app: any amount, no deadline. The gift is the charity's from the first confirmation. The
// charity claims from its dashboard: its browser signs a spend of its vault coins, and this server adds the
// platform's signature only if the spend pays the platform fee to the treasury. The server can never move vault
// coins alone, and after about a year the charity can move them without the server.
//
// Env: C4C_BTC_COSIGNER_XPRV (platform co-signer master key, xprv...), C4C_BTC_TREASURY_ADDRESS (the Foundation's
// Bitcoin address for fees). The vault is offered only when both are set.
import type { Db } from "mongodb";
import { randomUUID } from "node:crypto";
import { HDKey } from "@scure/bip32";
import { hex } from "@scure/base";
import * as btc from "@scure/btc-signer";
import { alertCharity } from "./alerts";
import { alchemyBtcEnabled, broadcast, btcRpc, feeRate, mempoolAccepts } from "./btcRelay";
import {
  DUST_SATS, NET, VAULT_ACCOUNT_PATH, VAULT_CSV_BLOCKS, VAULT_FEE_BPS, claimFee, claimWitness, fingerprintHex, finalize, platformFee,
  signDigest, spendDigest, vaultAddress, vaultDescriptor, vaultKeys, vaultScript, vaultSpend, verifySig, type ClaimInput,
} from "./vaultCore";

const ESPLORA = (process.env.BTC_ESPLORA_URL ?? "https://mempool.space/api").replace(/\/+$/, "");
const MAX_CLAIM_INPUTS = 100;

let cosignerCache: { xprv: string; root: HDKey; account: HDKey } | null = null;
function cosigner() {
  const xprv = process.env.C4C_BTC_COSIGNER_XPRV ?? "";
  if (cosignerCache?.xprv !== xprv) {
    const root = HDKey.fromExtendedKey(xprv);
    if (!root.privateKey || root.depth !== 0) throw new Error("C4C_BTC_COSIGNER_XPRV must be a master private key");
    cosignerCache = { xprv, root, account: root.derive(VAULT_ACCOUNT_PATH) };
  }
  return cosignerCache!;
}
export const platformVaultKey = () => ({ xpub: cosigner().account.publicExtendedKey, fingerprint: fingerprintHex(cosigner().root) });

export function treasuryAddress(): string | null {
  const a = process.env.C4C_BTC_TREASURY_ADDRESS ?? "";
  try {
    btc.Address(NET).decode(a);
    return a;
  } catch {
    return null;
  }
}

export function vaultEnabled(): boolean {
  if (!/^xprv[1-9A-HJ-NP-Za-km-z]{100,}$/.test(process.env.C4C_BTC_COSIGNER_XPRV ?? "") || !treasuryAddress()) return false;
  try { cosigner(); return true; } catch { return false; }
}

const isAddress = (a: unknown): a is string => {
  if (typeof a !== "string" || a.length > 100) return false;
  try { btc.Address(NET).decode(a); return true; } catch { return false; }
};

/** The script of a vault order's address, rebuilt from the keys it was made with. */
const orderScript = (o: any) => vaultScript(vaultKeys(o.vault_xpub, o.vault_platform_xpub, o.vault_index));

/** Creates a vault donation: the next address of the charity's vault. */
export async function createVaultOrder(db: Db, prefix: string, opts: { charity: any; sats: number; refundAddress: string | null; userId: string | null }) {
  const v = opts.charity.btc_vault;
  if (!v?.xpub || !vaultEnabled()) return { error: "This charity isn't set up to receive Bitcoin yet." as const };
  const platform = platformVaultKey();
  const counter: any = await db.collection(prefix + "counters").findOneAndUpdate(
    { _id: `btc_vault:${opts.charity._id}` } as any, { $inc: { n: 1 } }, { upsert: true, returnDocument: "after" },
  );
  const index = Number(counter?.n);
  if (!Number.isSafeInteger(index) || index < 1) throw new Error("vault index allocation failed");
  const script = vaultScript(vaultKeys(v.xpub, platform.xpub, index));
  const doc = {
    _id: randomUUID(), mode: "vault", payout: "btc", sats: opts.sats, refund_address: opts.refundAddress,
    charity_application_id: opts.charity._id, charity_wallet: String(opts.charity.wallet_address ?? "").toLowerCase(),
    vault_index: index, vault_xpub: v.xpub, vault_fingerprint: v.fingerprint, vault_platform_xpub: platform.xpub,
    deposit_address: vaultAddress(script), witness_script: hex.encode(script),
    donor_user_id: opts.userId, status: "awaiting_payment", btc_txid: null, claimed_txs: [] as string[],
    created_at: new Date(), updated_at: new Date(),
  };
  await db.collection(prefix + "btc_orders").insertOne(doc as any);
  return { order: doc };
}

async function btcUsd(): Promise<number | null> {
  try {
    const r = await fetch(`${ESPLORA.replace(/\/api$/, "")}/api/v1/prices`, { signal: AbortSignal.timeout(8_000) });
    const usd = Number((await r.json())?.USD);
    return Number.isFinite(usd) && usd > 0 ? usd : null;
  } catch {
    return null;
  }
}

/**
 * Follows a vault donation's address. Once the payment confirms, the gift is recorded as the charity's (the
 * platform fee is shown as owed: it is taken when the charity claims).
 */
export async function observeVaultOrder(db: Db, prefix: string, o: any, paidTo: (a: string) => Promise<{ txid: string; sats: number; confirmed: boolean } | null>) {
  const orders = db.collection(prefix + "btc_orders");
  if (o.status === "failed") return o;
  const donated = o.status === "donated";
  const paid = await paidTo(o.deposit_address).catch((e) => { console.error(`vault lookup ${o._id}:`, e?.message ?? e); return undefined; });
  const set: any = { updated_at: new Date(), btc_lookup_ok: paid !== undefined };
  // The address summary counts everything it ever received, so claims never make it go down.
  if (paid) Object.assign(set, { btc_received_sats: paid.sats, btc_confirmed: paid.confirmed, btc_seen_at: o.btc_seen_at ?? new Date(), btc_txid: o.btc_txid ?? (paid.txid || null) });
  if (paid && !donated) set.status = "in_progress";
  await orders.updateOne({ _id: o._id } as any, { $set: set });
  // Record what is new and confirmed: the first gift, or a later one to the same address.
  const recorded = Number(o.recorded_sats ?? 0);
  if (paid?.confirmed && paid.sats > recorded) {
    const claimed = await orders.updateOne(
      { _id: o._id, $or: [{ recorded_sats: recorded }, ...(recorded === 0 ? [{ recorded_sats: { $exists: false } }] : [])] } as any,
      { $set: { recorded_sats: paid.sats, status: "donated", updated_at: new Date() } },
    );
    if (claimed.modifiedCount) {
      const gift = paid.sats - recorded;
      const fee = platformFee(gift);
      const share = gift - fee;
      const usd = await btcUsd();
      await db.collection(prefix + "donations").insertOne({
        _id: randomUUID(), donor_user_id: o.donor_user_id, charity_application_id: o.charity_application_id, charity_wallet: o.charity_wallet,
        from_address: o.deposit_address, token_address: "btc", symbol: "BTC", chain_id: 0, chain: "bitcoin",
        amount: share / 1e8, amount_raw: String(share), usd_value: usd == null ? null : Math.round((share / 1e8) * usd * 100) / 100,
        tx_hash: (recorded ? `btc:${paid.txid}:${o._id}:${paid.sats}` : `btc:${paid.txid}:${o._id}`).toLowerCase(), flush_tx: null,
        source: "btc_vault", btc_txid: paid.txid, sats: gift, platform_fee_raw: String(fee), status: "confirmed",
        created_at: recorded ? new Date() : o.created_at, confirmed_at: new Date(), block_number: null,
      } as any).catch((e: any) => { if (e?.code !== 11000) throw e; });
    }
  }
  return orders.findOne({ _id: o._id } as any);
}

/** Daily: vault addresses that already have a gift are checked for more, which is recorded (and alerted) too. */
export async function vaultLateGifts(db: Db, prefix: string, paidTo: Parameters<typeof observeVaultOrder>[3]) {
  if (!vaultEnabled()) return 0;
  const orders = db.collection(prefix + "btc_orders");
  const due = await orders.find({ mode: "vault", status: "donated", $or: [{ late_check_at: { $exists: false } }, { late_check_at: { $lte: new Date() } }] } as any).limit(200).toArray();
  for (const o of due as any[]) {
    await orders.updateOne({ _id: o._id } as any, { $set: { late_check_at: new Date(Date.now() + 24 * 3_600_000) } });
    await observeVaultOrder(db, prefix, o, paidTo).catch((e) => console.error(`vault late ${o._id}:`, e?.message ?? e));
  }
  return due.length;
}

type VaultUtxo = { txid: string; vout: number; value: number; confirmed: boolean; height: number | null; order_id: string; address: string; index: number };

async function utxosWithHeight(address: string) {
  const res = await fetch(`${ESPLORA}/address/${encodeURIComponent(address)}/utxo`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Bitcoin UTXO lookup HTTP ${res.status}`);
  return ((await res.json()) as any[]).map((u) => ({ txid: String(u.txid), vout: Number(u.vout), value: Number(u.value), confirmed: u.status?.confirmed === true, height: u.status?.block_height ?? null }));
}
async function tipHeight(): Promise<number> {
  if (alchemyBtcEnabled()) {
    const n = await btcRpc<number>("getblockcount").catch(() => null);
    if (Number.isSafeInteger(n)) return n!;
  }
  const res = await fetch(`${ESPLORA}/blocks/tip/height`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Bitcoin tip lookup HTTP ${res.status}`);
  return Number(await res.text());
}

/** Everything sitting in a charity's vault, read from the Bitcoin network. */
export async function vaultCoins(db: Db, prefix: string, applicationId: string, lookup = utxosWithHeight) {
  const orders = await db.collection(prefix + "btc_orders")
    .find({ charity_application_id: applicationId, mode: "vault", btc_received_sats: { $gt: 0 } } as any)
    .sort({ created_at: 1 }).limit(500).toArray();
  const coins: VaultUtxo[] = [];
  for (const o of orders as any[]) {
    for (const u of await lookup(o.deposit_address)) coins.push({ ...u, order_id: o._id, address: o.deposit_address, index: o.vault_index });
  }
  return { coins, orders: orders as any[] };
}

export async function vaultStatus(db: Db, prefix: string, app: any, lookup = utxosWithHeight, tip = tipHeight) {
  const v = app.btc_vault;
  if (!v?.xpub || !vaultEnabled()) return { enabled: vaultEnabled(), set_up: !!v?.xpub };
  const platform = platformVaultKey();
  const { coins, orders } = await vaultCoins(db, prefix, app._id, lookup);
  const [height, rate] = await Promise.all([tip().catch(() => null), feeRate(6).catch(() => 2)]);
  const byOrder = new Map(orders.map((o) => [o._id, o]));
  const out = coins.map((c) => ({
    ...c, witness_script: byOrder.get(c.order_id)?.witness_script,
    // The keys this coin's address was made with (fixed per order).
    charity_xpub: byOrder.get(c.order_id)?.vault_xpub, platform_xpub: byOrder.get(c.order_id)?.vault_platform_xpub,
    // The charity alone can move a coin once it is VAULT_CSV_BLOCKS deep.
    recoverable_at_height: c.height != null ? c.height + VAULT_CSV_BLOCKS - 1 : null,
  }));
  const confirmed = out.filter((c) => c.confirmed).reduce((s, c) => s + c.value, 0);
  return {
    enabled: true, set_up: true, fee_bps: VAULT_FEE_BPS, csv_blocks: VAULT_CSV_BLOCKS, tip_height: height, fee_rate: rate,
    treasury_address: treasuryAddress(), platform_xpub: platform.xpub, platform_fingerprint: platform.fingerprint,
    charity_xpub: v.xpub, charity_fingerprint: v.fingerprint, descriptor: vaultDescriptor(v, platform),
    coins: out, claimable_sats: confirmed, pending_sats: out.filter((c) => !c.confirmed).reduce((s, c) => s + c.value, 0),
    platform_fee_sats: claimFee(confirmed),
  };
}

/**
 * Co-signs and broadcasts a claim the charity's browser built and signed. The claim must spend only this
 * charity's confirmed vault coins and pay the treasury at least the platform fee on everything it spends.
 */
export async function claimVault(db: Db, prefix: string, app: any, body: any, lookup = utxosWithHeight, send = broadcast, precheck = mempoolAccepts) {
  if (!vaultEnabled()) return { error: "Bitcoin vaults aren't available right now.", status: 503 };
  const v = app.btc_vault;
  if (!v?.xpub) return { error: "Set up your Bitcoin vault first.", status: 400 };
  const reqInputs: any[] = Array.isArray(body?.inputs) ? body.inputs : [];
  const reqOutputs: any[] = Array.isArray(body?.outputs) ? body.outputs : [];
  const sigs: any[] = Array.isArray(body?.sigs) ? body.sigs : [];
  if (!reqInputs.length || reqInputs.length > MAX_CLAIM_INPUTS || sigs.length !== reqInputs.length) return { error: "A claim needs between 1 and 100 coins, each signed.", status: 400 };
  if (!reqOutputs.length || reqOutputs.length > 10) return { error: "A claim needs between 1 and 10 outputs.", status: 400 };

  // Inputs: each must be one of this charity's confirmed vault coins, named once.
  const { coins, orders } = await vaultCoins(db, prefix, app._id, lookup);
  const byOrder = new Map(orders.map((o) => [o._id, o]));
  const seen = new Set<string>();
  const inputs: (ClaimInput & { order: any })[] = [];
  for (const r of reqInputs) {
    const key = `${String(r?.txid)}:${Number(r?.vout)}`;
    const coin = coins.find((c) => `${c.txid}:${c.vout}` === key);
    if (!coin || seen.has(key)) return { error: `Coin ${key} isn't in your vault (or is listed twice).`, status: 400 };
    if (!coin.confirmed) return { error: `Coin ${key} isn't confirmed yet.`, status: 400 };
    seen.add(key);
    const order = byOrder.get(coin.order_id);
    inputs.push({ txid: coin.txid, vout: coin.vout, value: coin.value, script: orderScript(order), order });
  }
  const total = inputs.reduce((s, i) => s + i.value, 0);

  // Outputs: valid addresses, no dust, and the treasury gets at least the platform fee.
  const treasury = treasuryAddress()!;
  const outputs = reqOutputs.map((o) => ({ address: String(o?.address ?? ""), amount: Number(o?.amount) }));
  if (outputs.some((o) => !isAddress(o.address) || !Number.isSafeInteger(o.amount) || o.amount < DUST_SATS)) return { error: "Every output needs a valid Bitcoin address and at least 546 sats.", status: 400 };
  const fee = claimFee(total);
  const toTreasury = outputs.filter((o) => o.address === treasury).reduce((s, o) => s + o.amount, 0);
  if (toTreasury < fee) return { error: `The claim must pay the ${VAULT_FEE_BPS / 100}% platform fee (${fee} sats) to ${treasury}.`, status: 400 };
  const spent = outputs.reduce((s, o) => s + o.amount, 0);
  const minerFee = total - spent;
  if (minerFee <= 0) return { error: "The outputs add up to more than the coins being claimed.", status: 400 };

  // Same transaction the browser built; check the charity's signature on every input.
  const tx = vaultSpend(inputs, outputs);
  const tooHigh = { error: "That network fee is too high. Lower the fee rate and try again.", status: 400 };
  if (minerFee > Math.max(20_000, total * 0.05)) return tooHigh;
  const platform = cosigner().account;
  const witnesses: Uint8Array[][] = [];
  for (let idx = 0; idx < inputs.length; idx++) {
    const i = inputs[idx]!;
    const keys = vaultKeys(i.order.vault_xpub, i.order.vault_platform_xpub, i.order.vault_index);
    const digest = spendDigest(tx, idx, i);
    let sigC: Uint8Array;
    try { sigC = hex.decode(String(sigs[idx] ?? "")); } catch { return { error: "A signature isn't valid hex.", status: 400 }; }
    if (!verifySig(sigC, digest, keys.c)) return { error: "The vault signature doesn't match. Check your 12 words and try again.", status: 400 };
    const p = platform.deriveChild(0).deriveChild(i.order.vault_index);
    if (!p.privateKey || hex.encode(p.publicKey!) !== hex.encode(keys.p)) throw new Error("platform key mismatch for a vault coin");
    witnesses.push(claimWitness(sigC, signDigest(p.privateKey, digest), i.script));
  }
  const done = finalize(tx, witnesses);
  if (minerFee / done.vsize > 500) return tooHigh;
  // Bitcoin Core's own check (testmempoolaccept) before anything is recorded or sent.
  const verdict = await precheck(done.hex).catch((e: any) => { console.error("testmempoolaccept:", e?.message ?? e); return null; });
  if (verdict && !verdict.allowed) return { error: `The Bitcoin network would reject this claim (${verdict.reason}). Nothing was sent.`, status: 400 };
  const claimId = randomUUID();
  // Recorded before broadcasting, so a crash can't lose track of a sent claim.
  await db.collection(prefix + "btc_vault_claims").insertOne({
    _id: claimId, application_id: app._id, txid: done.txid, tx_hex: done.hex, total_sats: total, platform_fee_sats: toTreasury,
    miner_fee_sats: minerFee, outputs, inputs: inputs.map((i) => ({ txid: i.txid, vout: i.vout, value: i.value, order_id: i.order._id })),
    status: "signed", created_at: new Date(),
  } as any);
  await send(done.hex, done.txid);
  await db.collection(prefix + "btc_vault_claims").updateOne({ _id: claimId } as any, { $set: { status: "broadcast", broadcast_at: new Date() } });
  await db.collection(prefix + "btc_orders").updateMany(
    { _id: { $in: [...new Set(inputs.map((i) => i.order._id))] } } as any, { $addToSet: { claimed_txs: done.txid } as any, $set: { updated_at: new Date() } },
  );
  const toCharity = outputs.filter((o) => o.address !== treasury);
  await alertCharity(db, prefix, app._id, {
    kind: "vault_claim_sent", title: `Bitcoin claimed: ${btcText(total - toTreasury - minerFee)} BTC on its way`,
    body: `Your claim of ${btcText(total)} BTC was sent: ${btcText(toCharity.reduce((s, o) => s + o.amount, 0))} BTC to ${toCharity.map((o) => o.address).join(", ")}, ` +
      `${btcText(toTreasury)} BTC platform fee, ${minerFee.toLocaleString("en-US")} sats network fee. Transaction ${done.txid}.`,
    link: "/dashboard", dedupe: `claim:${done.txid}`,
  });
  return { txid: done.txid, total_sats: total, platform_fee_sats: toTreasury, miner_fee_sats: minerFee };
}

const btcText = (sats: number) => (sats / 1e8).toFixed(8).replace(/\.?0+$/, "");

/** Weekly reminder to charities with confirmed Bitcoin waiting in their vault. */
export async function vaultReminders(db: Db, prefix = "") {
  const rows = await db.collection(prefix + "btc_orders").aggregate([
    { $match: { mode: "vault", status: "donated", claimed_txs: { $size: 0 } } },
    { $group: { _id: "$charity_application_id", sats: { $sum: "$btc_received_sats" }, oldest: { $min: "$created_at" } } },
  ]).toArray();
  const week = Math.floor(Date.now() / (7 * 24 * 3_600_000));
  for (const r of rows as any[]) {
    if (Date.now() - new Date(r.oldest).getTime() < 7 * 24 * 3_600_000) continue; // a week after the first unclaimed gift
    await alertCharity(db, prefix, r._id, {
      kind: "vault_claim_reminder", title: `${btcText(r.sats)} BTC is waiting in your Bitcoin vault`,
      body: `Donations of ${btcText(r.sats)} BTC are in your Bitcoin vault, ready to claim to your own wallet or account. Claim from your dashboard with your 12 words.`,
      link: "/dashboard", dedupe: `reminder:${r._id}:${week}`,
    });
  }
}
