import {
  defineChain,
  getContract,
  readContract,
  getContractEvents,
  prepareEvent,
  prepareContractCall,
  encode,
} from "thirdweb";
import { decodeAbiParameters, keccak256, stringToBytes } from "thirdweb/utils";
import { arbitrum } from "thirdweb/chains";
import { thirdwebClient, thirdwebConfigured } from "./c4c";
import { ARB_GOVERNANCE, C4C_LOCK } from "./contracts";

// Grant governance on Arbitrum One: votes are locked C4C (C4CLock, timestamp clock, so voting times are in
// seconds), plain counting (one unit of lock power is one vote; the treasury Safe can't vote), a USDC grant pool and a
// 2-day timelock. See docs/DEPLOYMENTS.md. Env vars
// (VITE_GOV_*) override these defaults (e.g. to point at a testnet).
const env = import.meta.env;
export const GOV = {
  chainId: Number(env.VITE_GOV_CHAIN_ID ?? 42161),
  rpc: (env.VITE_GOV_RPC as string) || "https://arb1.arbitrum.io/rpc",
  governor: (env.VITE_GOV_GOVERNOR as string) || ARB_GOVERNANCE.governor,
  pool: (env.VITE_GOV_POOL as string) || ARB_GOVERNANCE.pool,
  distributor: (env.VITE_GOV_DISTRIBUTOR as string) || ARB_GOVERNANCE.distributor,
  votes: (env.VITE_GOV_VOTES as string) || C4C_LOCK,
  explorer: (env.VITE_GOV_EXPLORER as string) || "https://arbiscan.io",
};


export const governanceConfigured =
  thirdwebConfigured && !!GOV.governor && !!GOV.pool && !!GOV.distributor && !!GOV.votes;

export const govChain = GOV.chainId === 42161 ? arbitrum : defineChain({ id: GOV.chainId, rpc: GOV.rpc });
export const govAddressUrl = (a: string) => `${GOV.explorer}/address/${a}`;

export const PROPOSAL_STATE = [
  "Pending",
  "Active",
  "Canceled",
  "Defeated",
  "Succeeded",
  "Queued",
  "Expired",
  "Executed",
] as const;

const at = (address: string) => getContract({ client: thirdwebClient, chain: govChain, address });

export interface GovSnapshot {
  poolUsd: number;
  currentEpoch: number;
  /** Seconds (the lock's clock is a timestamp). */
  votingDelaySeconds: number;
  votingPeriodSeconds: number;
}

export async function getGovSnapshot(): Promise<GovSnapshot | null> {
  if (!governanceConfigured) return null;
  const pool = at(GOV.pool);
  const gov = at(GOV.governor);
  const dist = at(GOV.distributor);
  const [poolRaw, epochRaw, vDelay, vPeriod] = await Promise.all([
    readContract({ contract: pool, method: "function balance() view returns (uint256)", params: [] }),
    readContract({ contract: dist, method: "function currentEpoch() view returns (uint256)", params: [] }),
    readContract({ contract: gov, method: "function votingDelay() view returns (uint256)", params: [] }),
    readContract({ contract: gov, method: "function votingPeriod() view returns (uint256)", params: [] }),
  ]);
  return {
    poolUsd: Number(poolRaw) / 1e6,
    currentEpoch: Number(epochRaw),
    votingDelaySeconds: Number(vDelay),
    votingPeriodSeconds: Number(vPeriod),
  };
}

export interface VotingPower {
  rawTokens: number; // voting power from locked C4C (amount x lock-length bonus, +25% with a Founder Pass)
  delegated: boolean; // has the account activated its votes via delegate()
}

export async function getVotingPower(account?: string): Promise<VotingPower | null> {
  if (!governanceConfigured || !account) return null;
  const votes = at(GOV.votes);
  const [raw, delegatee] = await Promise.all([
    readContract({ contract: votes, method: "function getVotes(address) view returns (uint256)", params: [account] }),
    readContract({ contract: votes, method: "function delegates(address) view returns (address)", params: [account] }).catch(
      () => "0x0000000000000000000000000000000000000000",
    ),
  ]);
  return {
    rawTokens: Number(raw) / 1e18,
    delegated: (delegatee as string).toLowerCase() !== "0x0000000000000000000000000000000000000000",
  };
}

export interface Allocation {
  charity: string;
  weightBps: number;
}
export interface ActiveProposal {
  id: string;
  state: number;
  /** Unix time (seconds) when voting ends. */
  deadline: number;
  against: number;
  forVotes: number;
  abstain: number;
  description: string;
  allocation: Allocation[];
  hasVoted: boolean;
  // Raw call arrays (from the ProposalCreated event) needed to queue/execute.
  targets: string[];
  values: string[];
  calldatas: string[];
  descriptionHash: string;
}

const PROPOSAL_CREATED = prepareEvent({
  signature:
    "event ProposalCreated(uint256 proposalId, address proposer, address[] targets, uint256[] values, string[] signatures, bytes[] calldatas, uint256 voteStart, uint256 voteEnd, string description)",
});

/** Most recent proposal + its live tallies/allocation. Null-safe; returns null if none/unreadable. */
export async function getLatestProposal(account?: string): Promise<ActiveProposal | null> {
  if (!governanceConfigured) return null;
  const gov = at(GOV.governor);
  try {
    const logs = await getContractEvents({ contract: gov, events: [PROPOSAL_CREATED], fromBlock: BigInt(ARB_GOVERNANCE.fromBlock) });
    if (!logs.length) return null;
    const latest = logs[logs.length - 1];
    const id = latest.args.proposalId as bigint;

    const [stateRaw, deadlineRaw, votes] = await Promise.all([
      readContract({ contract: gov, method: "function state(uint256) view returns (uint8)", params: [id] }),
      readContract({ contract: gov, method: "function proposalDeadline(uint256) view returns (uint256)", params: [id] }),
      readContract({
        contract: gov,
        method: "function proposalVotes(uint256) view returns (uint256 against, uint256 forVotes, uint256 abstain)",
        params: [id],
      }),
    ]);

    let allocation: Allocation[] = [];
    try {
      const cd = (latest.args.calldatas as string[])[0];
      const [charities, weights] = decodeAbiParameters(
        [{ type: "address[]" }, { type: "uint256[]" }],
        ("0x" + cd.slice(10)) as `0x${string}`,
      ) as [readonly string[], readonly bigint[]];
      allocation = charities.map((charity, i) => ({ charity, weightBps: Number(weights[i]) }));
    } catch {
      /* allocation decode is best-effort */
    }

    let hasVoted = false;
    if (account) {
      hasVoted = await readContract({
        contract: gov,
        method: "function hasVoted(uint256, address) view returns (bool)",
        params: [id, account],
      }).catch(() => false);
    }

    const description = latest.args.description as string;
    return {
      id: id.toString(),
      state: Number(stateRaw),
      deadline: Number(deadlineRaw),
      against: Number(votes[0]),
      forVotes: Number(votes[1]),
      abstain: Number(votes[2]),
      description,
      allocation,
      hasVoted,
      targets: (latest.args.targets as string[]).map(String),
      values: (latest.args.values as bigint[]).map((v) => v.toString()),
      calldatas: (latest.args.calldatas as string[]).map(String),
      descriptionHash: keccak256(stringToBytes(description)),
    };
  } catch {
    return null;
  }
}

/** Prepared castVote tx (support: 0=Against, 1=For, 2=Abstain) for useSendTransaction. */
export function prepareCastVote(proposalId: string, support: 0 | 1 | 2) {
  return prepareContractCall({
    contract: at(GOV.governor),
    method: "function castVote(uint256 proposalId, uint8 support) returns (uint256)",
    params: [BigInt(proposalId), support],
  });
}

/** Self-delegate C4C so the holder's balance counts as votes (ERC20Votes requires this). */
export function prepareSelfDelegate(account: string) {
  return prepareContractCall({
    contract: at(GOV.votes),
    method: "function delegate(address delegatee)",
    params: [account],
  });
}

/** Queue a Succeeded proposal into the Timelock. */
export function prepareQueue(p: ActiveProposal) {
  return prepareContractCall({
    contract: at(GOV.governor),
    method: "function queue(address[] targets, uint256[] values, bytes[] calldatas, bytes32 descriptionHash) returns (uint256)",
    params: [
      p.targets as `0x${string}`[],
      p.values.map((v) => BigInt(v)),
      p.calldatas as `0x${string}`[],
      p.descriptionHash as `0x${string}`,
    ],
  });
}

/** Execute a Queued proposal (after the Timelock delay). */
export function prepareExecute(p: ActiveProposal) {
  return prepareContractCall({
    contract: at(GOV.governor),
    method: "function execute(address[] targets, uint256[] values, bytes[] calldatas, bytes32 descriptionHash) payable returns (uint256)",
    params: [
      p.targets as `0x${string}`[],
      p.values.map((v) => BigInt(v)),
      p.calldatas as `0x${string}`[],
      p.descriptionHash as `0x${string}`,
    ],
  });
}

/** Build a proposal to allocate the pool across `charities` by `weightsBps` (must sum to 10000). */
export async function prepareProposeAllocation(charities: string[], weightsBps: number[], description: string) {
  const distCall = prepareContractCall({
    contract: at(GOV.distributor),
    method: "function distributeEpoch(address[] charities, uint256[] weightsBps) returns (uint256)",
    params: [charities, weightsBps.map((w) => BigInt(w))],
  });
  const calldata = await encode(distCall);
  return prepareContractCall({
    contract: at(GOV.governor),
    method: "function propose(address[] targets, uint256[] values, bytes[] calldatas, string description) returns (uint256)",
    params: [[GOV.distributor], [0n], [calldata], description],
  });
}

/** Whether a charity address is in the EpochDistributor's eligible set. */
export async function isCharityEligible(charity: string): Promise<boolean> {
  if (!governanceConfigured) return false;
  return readContract({
    contract: at(GOV.distributor),
    method: "function eligible(address) view returns (bool)",
    params: [charity],
  }).catch(() => false);
}
