// Reads for the C4C lock and Founder Pass on Arbitrum.
import { readContract } from "thirdweb";
import { arbC4CContract, FOUNDER_PASS_SUPPLY, lockContract, passContract } from "./contracts";

export interface LockState {
  balance: bigint;
  allowance: bigint;
  amount: bigint;
  end: number; // unix seconds, 0 = none
  passId: bigint; // 0 = none
  votes: bigint;
}

export async function readLockState(holder: string): Promise<LockState> {
  const [balance, allow, lock, votes] = await Promise.all([
    readContract({ contract: arbC4CContract(), method: "function balanceOf(address) view returns (uint256)", params: [holder] }),
    readContract({ contract: arbC4CContract(), method: "function allowance(address,address) view returns (uint256)", params: [holder, lockContract().address] }),
    readContract({ contract: lockContract(), method: "function lockOf(address) view returns (uint128 amount, uint48 end, uint256 passId)", params: [holder] }),
    readContract({ contract: lockContract(), method: "function getVotes(address) view returns (uint256)", params: [holder] }),
  ]);
  const [amount, end, passId] = lock as readonly [bigint, number, bigint];
  return { balance, allowance: allow, amount, end: Number(end), passId, votes };
}

/** Passes held by `holder`, by token id. The supply is fixed at 70, so this checks each one. */
export async function readOwnedPasses(holder: string): Promise<{ id: number; tier: string }[]> {
  const pass = passContract();
  const count = await readContract({ contract: pass, method: "function balanceOf(address) view returns (uint256)", params: [holder] });
  if (count === 0n) return [];
  const ids = Array.from({ length: FOUNDER_PASS_SUPPLY }, (_, i) => i + 1);
  const owners = await Promise.all(
    ids.map((id) => readContract({ contract: pass, method: "function ownerOf(uint256) view returns (address)", params: [BigInt(id)] }).catch(() => "")),
  );
  const mine = ids.filter((_, i) => owners[i].toLowerCase() === holder.toLowerCase());
  return Promise.all(
    mine.map(async (id) => ({ id, tier: await readContract({ contract: pass, method: "function tierName(uint256) view returns (string)", params: [BigInt(id)] }) })),
  );
}

/** Voting power for a new lock, matching C4CLock.powerFor. */
export function powerFor(amount: bigint, seconds: number, withPass: boolean) {
  const year = 365n * 86_400n;
  const left = BigInt(Math.min(seconds, 365 * 86_400));
  const p = amount + (amount * left) / year;
  return withPass ? (p * 12_500n) / 10_000n : p;
}

export const c4cNumber = (raw: bigint) => Number(raw / 10n ** 14n) / 10_000;
export const fmtC4C = (raw: bigint) => c4cNumber(raw).toLocaleString("en-US", { maximumFractionDigits: 2 });
