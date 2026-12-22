// CharityClaims on Arbitrum One: USDC gifts wait there under the charity's wallet until the charity claims them.
// The charity signs its claim in the browser (EIP-712); this server only submits it and pays the gas from the keeper
// (C4C_KEEPER_KEY), so a new wallet made in the portal needs no ETH. The signature fixes the gifts, the destination
// and a deadline, so the server can't send the money anywhere else. A charity with 1,000,000 C4C in a running
// C4CLock lock pays 2% instead of 2.5%; the contract checks that itself at claim time.
import { createPublicClient, createWalletClient, parseAbi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum } from "viem/chains";
import type { Db } from "mongodb";
import { charityClaims, syncGiftStates } from "./donations";
import { rpcTransport } from "./rpc";
import { alertCharity } from "./alerts";

export const C4C_LOCK: Address = "0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8";

const ABI = parseAbi([
  "function claimWithSig(address charity, uint256[] ids, address to, uint256 deadline, bytes signature) returns (uint256 toCharity, uint256 fee)",
  "function quoteClaim(address charity, uint256[] ids) view returns (uint256 toCharity, uint256 fee)",
  "function hasDiscount(address charity) view returns (bool)",
  "function nonces(address charity) view returns (uint256)",
  "function feeBps() view returns (uint256)",
  "function discountFeeBps() view returns (uint256)",
  "function discountMinLocked() view returns (uint256)",
]);
const LOCK_ABI = parseAbi(["function lockOf(address holder) view returns (uint128 amount, uint48 end, uint256 passId)"]);

const pub = () => createPublicClient({ chain: arbitrum, transport: rpcTransport(42161) });
const contract = () => charityClaims() as Address;

/** The charity's fee terms and lock, for its dashboard. */
export async function claimTerms(wallet: string) {
  const c = pub();
  const at = contract();
  const w = wallet as Address;
  const [feeBps, discountFeeBps, discountMinLocked, hasDiscount, nonce, lock] = await Promise.all([
    c.readContract({ address: at, abi: ABI, functionName: "feeBps" }),
    c.readContract({ address: at, abi: ABI, functionName: "discountFeeBps" }),
    c.readContract({ address: at, abi: ABI, functionName: "discountMinLocked" }),
    c.readContract({ address: at, abi: ABI, functionName: "hasDiscount", args: [w] }),
    c.readContract({ address: at, abi: ABI, functionName: "nonces", args: [w] }),
    c.readContract({ address: C4C_LOCK, abi: LOCK_ABI, functionName: "lockOf", args: [w] }),
  ]);
  return {
    fee_bps: Number(feeBps),
    discount_fee_bps: Number(discountFeeBps),
    discount_min_locked: discountMinLocked.toString(),
    has_discount: hasDiscount,
    nonce: nonce.toString(),
    locked: lock[0].toString(),
    lock_end: Number(lock[1]),
  };
}

/** What claiming these gifts pays now (the discount applied if the charity has it). */
export async function quote(wallet: string, ids: bigint[]) {
  const [toCharity, fee] = await pub().readContract({ address: contract(), abi: ABI, functionName: "quoteClaim", args: [wallet as Address, ids] });
  return { to_charity_raw: toCharity.toString(), fee_raw: fee.toString() };
}

export const gaslessClaimsEnabled = () => !!charityClaims() && !!process.env.C4C_KEEPER_KEY;

/** Submit a charity's signed claim, paying the gas from the keeper. Simulates first, so a bad claim costs nothing. */
export async function submitSignedClaim(charity: string, ids: bigint[], to: string, deadline: bigint, signature: Hex) {
  const k = process.env.C4C_KEEPER_KEY;
  if (!k) throw new Error("C4C_KEEPER_KEY is not set");
  const account = privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex);
  const c = pub();
  const { request, result } = await c.simulateContract({
    account, address: contract(), abi: ABI, functionName: "claimWithSig",
    args: [charity as Address, ids, to as Address, deadline, signature],
  });
  const wallet = createWalletClient({ account, chain: arbitrum, transport: rpcTransport(42161) });
  const hash = await wallet.writeContract(request);
  const receipt = await c.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (receipt.status !== "success") throw new Error("The claim transaction failed");
  return { tx_hash: hash, to_charity_raw: result[0].toString(), fee_raw: result[1].toString() };
}

const DAY = 24 * 3_600_000;
/** A donor can take back a gift its charity hasn't claimed after this long (CharityClaims.RECLAIM_AFTER). */
export const RECLAIM_AFTER_MS = 365 * DAY;
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Reminders for USDC waiting to be claimed (run hourly):
 *  - weekly, to each charity with gifts waiting a week or more: how much is waiting;
 *  - once per gift, 35 days before its donor may take it back: which gift and from when.
 * Claim states are refreshed from the chain first, so a gift already claimed never triggers a reminder.
 */
export async function usdcClaimReminders(db: Db, prefix = "", sync: typeof syncGiftStates = syncGiftStates) {
  if (!charityClaims()) return 0;
  const donations = db.collection<any>(prefix + "donations");
  const waiting = await donations.find({ status: "confirmed", claim_state: "waiting", created_at: { $lt: new Date(Date.now() - 7 * DAY) } }).limit(2000).toArray();
  if (!waiting.length) return 0;
  await sync(db, waiting, prefix + "donations");
  const still = waiting.filter((d) => d.claim_state === "waiting");
  const byCharity = new Map<string, any[]>();
  for (const d of still) byCharity.set(d.charity_application_id, [...(byCharity.get(d.charity_application_id) ?? []), d]);
  const week = Math.floor(Date.now() / (7 * DAY));
  let n = 0;
  for (const [appId, gifts] of byCharity) {
    const total = gifts.reduce((s, g) => s + Number(g.amount), 0);
    const a = await alertCharity(db, prefix, appId, {
      kind: "usdc_claim_reminder", title: `${usd(total)} USDC is waiting for you to claim`,
      body: `${gifts.length === 1 ? "A donation" : `${gifts.length} donations`} totaling ${usd(total)} USDC ${gifts.length === 1 ? "is" : "are"} waiting for you on Crypto 4 A Cause. Claim from your dashboard: you only sign, and we pay the network fee.`,
      link: "/dashboard", dedupe: `usdc_reminder:${appId}:${week}`,
    });
    if (a) n++;
    for (const g of gifts) {
      const reclaimAt = new Date(g.created_at).getTime() + RECLAIM_AFTER_MS;
      if (reclaimAt - Date.now() > 35 * DAY) continue;
      const w = await alertCharity(db, prefix, appId, {
        kind: "usdc_reclaim_warning", title: `Claim ${usd(Number(g.amount))} USDC before ${new Date(reclaimAt).toDateString()}`,
        body: `A donation of ${usd(Number(g.amount))} USDC made on ${new Date(g.created_at).toDateString()} hasn't been claimed. From ${new Date(reclaimAt).toDateString()} its donor can take it back. Claim it from your dashboard before then.`,
        link: "/dashboard", dedupe: `usdc_reclaim_warning:${g._id}`,
      });
      if (w) n++;
    }
  }
  return n;
}
