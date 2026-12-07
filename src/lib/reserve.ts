import { getContract, readContract, getContractEvents, prepareEvent } from "thirdweb";
import { getRpcClient, eth_blockNumber } from "thirdweb/rpc";
import { thirdwebClient, thirdwebConfigured, arbitrumChain, ARBITRUM_CHAIN_ID } from "./c4c";
import { ARB_GOVERNANCE } from "./contracts";

// Arbitrum One makes about 4 blocks a second: ~10.4M blocks in 30 days. Rounded up so the window covers the last
// 30 days for the YieldDistributed grant sum.
const BLOCKS_30D = 11_000_000n;

// StrategicReserve (the endowment) on Arbitrum One, administered by the Arbitrum Safe. See docs/DEPLOYMENTS.md.
// asset = native USDC (6 decimals). Empty until deployed.
import { STRATEGIC_RESERVE } from "./addresses";
export { STRATEGIC_RESERVE };
export const USDC_ARBITRUM = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
export const USDC_DECIMALS = 6;

export const ARBISCAN = "https://arbiscan.io";
export const reserveExplorerUrl = () => `${ARBISCAN}/address/${STRATEGIC_RESERVE}`;

const toUsd = (v: bigint) => Number(v) / 10 ** USDC_DECIMALS;

const contractAt = (address: string) =>
  getContract({ client: thirdwebClient, chain: arbitrumChain, address });

export interface ReserveVault {
  sink: string;
  vault: string;
  name: string;
  assetsUsd: number;
  pct: number; // share of total reserve, 0-100
  apy: number | null; // net APY %, from Morpho API (null if unavailable)
}

export interface ReserveSnapshot {
  principalUsd: number;
  totalUsd: number;
  distributableUsd: number;
  idleUsd: number;
  deployedUsd: number;
  deployedPct: number; // % of corpus deployed into yield venues, 0-100
  netApy: number | null; // reserve-weighted net APY %, or null
  grantedYield30dUsd: number | null; // Σ YieldDistributed over last 30d, or null if unreadable
  vaults: ReserveVault[];
  isEmpty: boolean; // corpus not yet seeded (totalAssets == 0)
}

/**
 * Sum of realized yield distributed to causes over the last ~30 days, read from the
 * reserve's `YieldDistributed(to, amount)` events. Returns USD (number) or null on any
 * failure (e.g. RPC log-range limit) — callers must show "unknown", never a fake number.
 */
async function fetchGrantedYield30d(reserveAddress: string): Promise<number | null> {
  try {
    const rpc = getRpcClient({ client: thirdwebClient, chain: arbitrumChain });
    const latest = await eth_blockNumber(rpc);
    const fromBlock = latest > BLOCKS_30D ? latest - BLOCKS_30D : 0n;
    const event = prepareEvent({
      signature: "event YieldDistributed(address indexed to, uint256 amount)",
    });
    const logs = await getContractEvents({
      contract: contractAt(reserveAddress),
      events: [event],
      fromBlock,
      toBlock: latest,
    });
    const total = logs.reduce((sum, log) => sum + ((log.args?.amount as bigint) ?? 0n), 0n);
    return toUsd(total);
  } catch {
    return null;
  }
}

/**
 * Best-effort net APY for an ERC-4626 (Morpho MetaMorpho) vault via Morpho's public
 * GraphQL API. Returns a percentage (e.g. 8.4) or null on any failure — callers must
 * treat null as "unknown" and never fabricate a number.
 */
async function fetchMorphoApy(vaultAddress: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await fetch("https://blue-api.morpho.org/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        query: `query ($address: String!, $chainId: Int!) {
          vaultByAddress(address: $address, chainId: $chainId) { state { netApy } }
        }`,
        variables: { address: vaultAddress.toLowerCase(), chainId: ARBITRUM_CHAIN_ID },
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const netApy = json?.data?.vaultByAddress?.state?.netApy;
    return typeof netApy === "number" ? netApy * 100 : null;
  } catch {
    return null;
  }
}

/**
 * Read the live StrategicReserve state on Arbitrum One. Returns null when thirdweb isn't
 * configured (no VITE_THIRDWEB_CLIENT_ID) so callers can fall back gracefully.
 */
export async function getReserveSnapshot(signal?: AbortSignal): Promise<ReserveSnapshot | null> {
  if (!thirdwebConfigured || !STRATEGIC_RESERVE) return null;

  const reserve = contractAt(STRATEGIC_RESERVE);
  const usdc = contractAt(USDC_ARBITRUM);

  const [principalRaw, totalRaw, distributableRaw, idleRaw, sinkCountRaw, grantedYield30dUsd] =
    await Promise.all([
      readContract({ contract: reserve, method: "function principal() view returns (uint256)", params: [] }),
      readContract({ contract: reserve, method: "function totalAssets() view returns (uint256)", params: [] }),
      readContract({ contract: reserve, method: "function distributableYield() view returns (uint256)", params: [] }),
      readContract({ contract: usdc, method: "function balanceOf(address) view returns (uint256)", params: [STRATEGIC_RESERVE] }),
      readContract({ contract: reserve, method: "function sinkCount() view returns (uint256)", params: [] }),
      fetchGrantedYield30d(STRATEGIC_RESERVE),
    ]);

  const totalUsd = toUsd(totalRaw);
  const idleUsd = toUsd(idleRaw);
  const deployedUsd = Math.max(totalUsd - idleUsd, 0);

  // Resolve each registered sink → its position value + underlying Morpho vault + APY.
  const n = Number(sinkCountRaw);
  const vaults: ReserveVault[] = [];
  for (let i = 0; i < n; i++) {
    const sink = await readContract({
      contract: reserve,
      method: "function sinks(uint256) view returns (address)",
      params: [BigInt(i)],
    });
    const sinkC = contractAt(sink);
    const [assetsRaw, vaultAddr] = await Promise.all([
      readContract({ contract: sinkC, method: "function totalAssets() view returns (uint256)", params: [] }),
      readContract({ contract: sinkC, method: "function vault() view returns (address)", params: [] }),
    ]);
    let name = "Morpho vault";
    try {
      name = await readContract({
        contract: contractAt(vaultAddr),
        method: "function name() view returns (string)",
        params: [],
      });
    } catch {
      /* keep default */
    }
    const assetsUsd = toUsd(assetsRaw);
    vaults.push({
      sink,
      vault: vaultAddr,
      name,
      assetsUsd,
      pct: totalUsd > 0 ? (assetsUsd / totalUsd) * 100 : 0,
      apy: await fetchMorphoApy(vaultAddr, signal),
    });
  }

  // Reserve net APY = position-weighted average of the vault APYs we could resolve.
  // When nothing is deployed yet (genesis), fall back to the simple average of the
  // registered venues' current APYs as an indicative rate rather than showing nothing.
  const resolvable = vaults.filter((v) => v.apy !== null) as (ReserveVault & { apy: number })[];
  const deployed = resolvable.filter((v) => v.assetsUsd > 0);
  let netApy: number | null = null;
  if (deployed.length > 0) {
    const weighted = deployed.reduce((s, v) => s + v.apy * v.assetsUsd, 0);
    const base = deployed.reduce((s, v) => s + v.assetsUsd, 0);
    netApy = weighted / base;
  } else if (resolvable.length > 0) {
    netApy = resolvable.reduce((s, v) => s + v.apy, 0) / resolvable.length;
  }

  return {
    principalUsd: toUsd(principalRaw),
    totalUsd,
    distributableUsd: toUsd(distributableRaw),
    idleUsd,
    deployedUsd,
    deployedPct: totalUsd > 0 ? (deployedUsd / totalUsd) * 100 : 0,
    netApy,
    grantedYield30dUsd,
    vaults,
    isEmpty: totalRaw === 0n,
  };
}
