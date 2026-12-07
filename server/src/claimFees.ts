// Records what each USDC claim actually paid. CharityClaims emits Claimed(id, charity, to, toCharity, fee) for every
// gift claimed, whether we relayed the claim or the charity sent it from its own wallet. This walks those events
// forward from the contract's deploy block in chunks (Alchemy's free tier allows only 10-block log queries, so logs
// come from Uniblock, else the public Arbitrum RPC) and writes the fee onto the gift. The review desk totals it.
import type { Db } from "mongodb";
import { keccak256, toHex } from "viem";
import { charityClaims } from "./donations";

export const CLAIMED_TOPIC = keccak256(toHex("Claimed(uint256,address,address,uint256,uint256)"));
/** Block of the CharityClaims deploy tx 0xe4440efb…599e on Arbitrum One. */
const DEPLOY_BLOCK = Number(process.env.C4C_CHARITY_CLAIMS_FROM_BLOCK ?? 530_889_301);
const CHUNK = 50_000; // Uniblock refuses ranges over 100k blocks
const MAX_CHUNKS = 20; // per run; the next run carries on from the cursor
const CONFIRMATIONS = 20;

const logsRpc = () => process.env.RPC_LOGS_42161
  ?? (process.env.UNIBLOCK_API_KEY ? `https://api.uniblock.dev/uni/v1/json-rpc?chainId=42161&apiKey=${encodeURIComponent(process.env.UNIBLOCK_API_KEY)}` : "https://arb1.arbitrum.io/rpc");

async function call<T>(method: string, params: unknown[], url = logsRpc()): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${method} HTTP ${res.status}`);
  const j: any = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
}

export type ClaimLog = { gift_id: string; charity: string; to: string; to_charity_raw: bigint; fee_raw: bigint; tx_hash: string; block: number };

export function parseClaimed(l: { topics: string[]; data: string; transactionHash: string; blockNumber: string }): ClaimLog {
  const d = l.data.slice(2);
  const w = (i: number) => BigInt("0x" + d.slice(i * 64, (i + 1) * 64));
  return {
    gift_id: BigInt(l.topics[1]).toString(), charity: "0x" + l.topics[2].slice(26).toLowerCase(), to: "0x" + d.slice(24, 64).toLowerCase(),
    to_charity_raw: w(1), fee_raw: w(2), tx_hash: l.transactionHash.toLowerCase(), block: parseInt(l.blockNumber, 16),
  };
}

/** Writes one claim onto its gift (idempotent: the same event always writes the same values). */
export async function recordClaim(db: Db, prefix: string, c: ClaimLog, at: Date) {
  await db.collection<any>(prefix + "donations").updateMany({ claim_gift_id: c.gift_id }, {
    $set: {
      claim_state: "claimed", claim_tx_hash: c.tx_hash, claim_block: c.block, claim_at: at, claim_to: c.to,
      claim_fee_raw: c.fee_raw.toString(), claim_fee: Number(c.fee_raw) / 1e6, claim_to_charity_raw: c.to_charity_raw.toString(),
    },
    $min: { claim_settled_at: at },
  });
}

/** One pass: from the saved cursor to the latest confirmed block, at most MAX_CHUNKS chunks. Returns claims recorded. */
export async function scanClaimFees(db: Db, prefix = "", rpc = call): Promise<number> {
  const contract = charityClaims();
  if (!contract) return 0;
  const state = db.collection<any>(prefix + "sync_state");
  const cur = await state.findOne({ _id: "claimed_events" });
  let from = cur?.next_block ?? DEPLOY_BLOCK;
  const latest = parseInt(await rpc<string>("eth_blockNumber", []), 16) - CONFIRMATIONS;
  let n = 0;
  const times = new Map<number, Date>();
  for (let i = 0; i < MAX_CHUNKS && from <= latest; i++) {
    const to = Math.min(from + CHUNK - 1, latest);
    const logs = await rpc<any[]>("eth_getLogs", [{ address: contract, topics: [CLAIMED_TOPIC], fromBlock: toHex(from), toBlock: toHex(to) }]);
    for (const l of logs) {
      const c = parseClaimed(l);
      if (!times.has(c.block)) {
        const b = await rpc<{ timestamp: string }>("eth_getBlockByNumber", [toHex(c.block), false]);
        times.set(c.block, new Date(parseInt(b.timestamp, 16) * 1000));
      }
      await recordClaim(db, prefix, c, times.get(c.block)!);
      n++;
    }
    from = to + 1;
    await state.updateOne({ _id: "claimed_events" }, { $set: { next_block: from, updated_at: new Date() } }, { upsert: true });
  }
  return n;
}
