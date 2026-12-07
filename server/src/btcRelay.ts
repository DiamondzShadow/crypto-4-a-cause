// Bitcoin side of exchange-safe donations. Exchanges and apps (Coinbase, Cash App, Kraken...) take their fee out of
// the amount sent and can hold a send to a new address for 15 minutes or more, while a BOB Gateway order needs at
// least its quoted amount within about 10 minutes of being made. So a donor paying from an exchange pays an address
// of ours instead: it never expires and takes any amount. btc.ts then makes the Gateway order for what arrived and
// pays it from here with a transaction signed by this module.
//
// Env: C4C_BTC_RELAY_XPRV, a BIP32 master private key (xprv...). Order n pays to the BIP84 address m/84'/0'/0'/0/n.
import { HDKey } from "@scure/bip32";
import { hex } from "@scure/base";
import * as btc from "@scure/btc-signer";

const NET = btc.NETWORK;
const ESPLORA = (process.env.BTC_ESPLORA_URL ?? "https://mempool.space/api").replace(/\/+$/, "");
/** Outputs below this are non-standard (dust) and nodes won't relay them. */
export const DUST_SATS = 546;

/**
 * Bitcoin Core JSON-RPC through Alchemy (ALCHEMY_API_KEY), used first where available: broadcast, fee estimate,
 * tip height and testmempoolaccept. Address lookups stay on Esplora (mempool.space): a node has no address index.
 */
export const alchemyBtcEnabled = () => !!process.env.ALCHEMY_API_KEY;
export async function btcRpc<T = any>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(`https://bitcoin-mainnet.g.alchemy.com/v2/${encodeURIComponent(process.env.ALCHEMY_API_KEY ?? "")}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000),
  });
  const j: any = await res.json().catch(() => null);
  if (!res.ok && !j) throw new Error(`Bitcoin RPC HTTP ${res.status}`);
  if (j?.error) throw Object.assign(new Error(`${method}: ${j.error.message}`), { rpcCode: j.error.code });
  return j.result as T;
}

/** Bitcoin Core's verdict on a signed transaction, without broadcasting it. null when no node is configured. */
export async function mempoolAccepts(txHex: string): Promise<{ allowed: boolean; reason: string } | null> {
  if (!alchemyBtcEnabled()) return null;
  const [r] = await btcRpc<any[]>("testmempoolaccept", [[txHex]]);
  return { allowed: r?.allowed === true, reason: String(r?.["reject-reason"] ?? "") };
}

export const relayEnabled = () => /^xprv[1-9A-HJ-NP-Za-km-z]{100,}$/.test(process.env.C4C_BTC_RELAY_XPRV ?? "");

let rootCache: { xprv: string; key: HDKey } | null = null;
function root(): HDKey {
  const xprv = process.env.C4C_BTC_RELAY_XPRV ?? "";
  if (!relayEnabled()) throw new Error("C4C_BTC_RELAY_XPRV is not set");
  if (rootCache?.xprv !== xprv) rootCache = { xprv, key: HDKey.fromExtendedKey(xprv) };
  return rootCache!.key;
}

function relayKey(index: number): HDKey {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2 ** 31) throw new Error(`bad relay index ${index}`);
  const k = root().derive(`m/84'/0'/0'/0/${index}`);
  if (!k.privateKey || !k.publicKey) throw new Error("relay key derivation failed");
  return k;
}

/** The deposit address for relay order `index` (native SegWit, bc1q...). */
export const relayAddress = (index: number): string => btc.p2wpkh(relayKey(index).publicKey!, NET).address!;

export type Utxo = { txid: string; vout: number; value: number; confirmed: boolean };

async function esplora(path: string, init?: RequestInit) {
  const res = await fetch(`${ESPLORA}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  return res;
}

/** Unspent outputs at an address, mempool included. */
export async function utxosOf(address: string): Promise<Utxo[]> {
  const res = await esplora(`/address/${encodeURIComponent(address)}/utxo`);
  if (!res.ok) throw new Error(`Bitcoin UTXO lookup HTTP ${res.status}`);
  const rows: any[] = await res.json();
  return rows.map((u) => ({ txid: String(u.txid), vout: Number(u.vout), value: Number(u.value), confirmed: u.status?.confirmed === true }));
}

/** Whether the network knows a transaction (in a block or in the mempool). */
export async function txKnown(txid: string): Promise<boolean> {
  const res = await esplora(`/tx/${encodeURIComponent(txid)}/status`);
  if (res.status === 404 || res.status === 400) return false;
  if (!res.ok) throw new Error(`Bitcoin tx lookup HTTP ${res.status}`);
  return true;
}

/**
 * sat/vB to confirm within `blocks` (2: next block or two, for relay forwards racing a Gateway quote; 6: about an
 * hour, for charity claims, which aren't urgent).
 */
export async function feeRate(blocks = 2): Promise<number> {
  if (alchemyBtcEnabled()) {
    const est = await btcRpc<any>("estimatesmartfee", [blocks, "ECONOMICAL"]).catch(() => null);
    const satVb = Number(est?.feerate) * 1e5; // BTC/kvB -> sat/vB
    if (Number.isFinite(satVb) && satVb > 0) return Math.min(Math.max(Math.ceil(satVb), 1), 500);
  }
  const res = await esplora("/v1/fees/recommended");
  if (!res.ok) throw new Error(`Bitcoin fee lookup HTTP ${res.status}`);
  const fees = await res.json();
  const fastest = Number(blocks <= 2 ? fees?.fastestFee : fees?.hourFee);
  if (!Number.isFinite(fastest) || fastest <= 0) throw new Error("Bitcoin fee lookup: bad rate");
  return Math.min(Math.max(Math.ceil(fastest), 1), 500);
}

/** Broadcasts a signed transaction; returns its txid. An already-known transaction counts as broadcast. */
export async function broadcast(txHex: string, txid: string): Promise<string> {
  if (alchemyBtcEnabled()) {
    try {
      return await btcRpc<string>("sendrawtransaction", [txHex]);
    } catch (e: any) {
      // Already in the mempool or a block: that counts as sent.
      if (/already|txn-already-known|-27/.test(String(e?.message)) || e?.rpcCode === -27) return txid;
      console.error(`alchemy broadcast ${txid}:`, e?.message ?? e, "- trying mempool.space");
    }
  }
  const res = await esplora("/tx", { method: "POST", body: txHex, headers: { "content-type": "text/plain" } });
  if (res.ok) return (await res.text()).trim();
  const msg = await res.text().catch(() => "");
  if (await txKnown(txid).catch(() => false)) return txid;
  throw new Error(`Bitcoin broadcast HTTP ${res.status}: ${msg.slice(0, 200)}`);
}

export type Output = { address: string; amount: bigint } | { opReturn: string };

/** Signs a transaction spending exactly `utxos` of relay address `index` to `outputs` (no change: the rest is the fee). */
export function signSpend(index: number, utxos: Utxo[], outputs: Output[]) {
  if (!utxos.length) throw new Error("nothing to spend");
  const key = relayKey(index);
  const pay = btc.p2wpkh(key.publicKey!, NET);
  const tx = new btc.Transaction();
  for (const u of utxos) tx.addInput({ txid: u.txid, index: u.vout, witnessUtxo: { script: pay.script, amount: BigInt(u.value) } });
  for (const o of outputs) {
    if ("opReturn" in o) tx.addOutput({ script: btc.Script.encode(["RETURN", hex.decode(o.opReturn.replace(/^0x/, ""))]), amount: 0n });
    else {
      if (o.amount < BigInt(DUST_SATS)) throw new Error(`output below dust: ${o.amount}`);
      tx.addOutputAddress(o.address, o.amount, NET);
    }
  }
  const total = utxos.reduce((s, u) => s + BigInt(u.value), 0n);
  const out = outputs.reduce((s, o) => s + ("amount" in o ? o.amount : 0n), 0n);
  if (out > total) throw new Error("outputs exceed inputs");
  tx.sign(key.privateKey!);
  tx.finalize();
  return { hex: tx.hex, txid: tx.id, vsize: tx.vsize, fee: Number(total - out) };
}

/**
 * The network fee for spending `utxos` to one output at `rate`, sized for a Taproot output (the largest standard
 * kind, which is what Gateway's deposit addresses are) unless `to` names the real destination.
 */
export function spendFee(index: number, utxos: Utxo[], rate: number, to?: string): number {
  const pub = relayKey(index).publicKey!;
  const dest = to ?? btc.p2tr(pub.slice(1), undefined, NET).address!;
  const total = utxos.reduce((s, u) => s + u.value, 0);
  const draft = signSpend(index, utxos, [{ address: dest, amount: BigInt(Math.max(total - 1_000, DUST_SATS)) }]);
  // +1 vB: a signature can be a byte longer than the draft's.
  return Math.ceil((draft.vsize + 1) * rate);
}
