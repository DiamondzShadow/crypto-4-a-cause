import { defineChain, getContract, readContract } from "thirdweb";
import { thirdwebClient, thirdwebConfigured } from "./c4c";

// Story L1 (Homer mainnet, chainId 1514, native $IP). Charities are registered here as
// Story IP Assets via the CauseIPNFT registry. See docs/DEPLOYMENTS.md.
export const STORY_CHAIN_ID = 1514;
export const storyChain = defineChain({
  id: STORY_CHAIN_ID,
  rpc: "https://mainnet.storyrpc.io",
  nativeCurrency: { name: "IP", symbol: "IP", decimals: 18 },
});

export const CAUSE_IPNFT = "0xBA647315C5A3E7470e98D00A4B2d1e94a4b2e571";
export const STORY_EXPLORER = "https://www.storyscan.io";

// PIL terms #25 (the genesis cause's license) is a commercial-remix template with a 5%
// commercial revenue share, currency WIP, RoyaltyPolicyLAP — its configured, on-chain
// license parameters (see the genesis registration in DEPLOYMENTS.md), not a display metric.
export const GENESIS_PIL_REV_SHARE_PCT = 5;

export const CAUSE_IP_REGISTRY_NAME = "C4C Cause IP";

// Deployed, verifiable on-chain constants for the genesis cause-IP (the C4C Fund itself).
// Shown as references regardless of wallet/RPC config — every value is checkable on Story.
export const GENESIS_CAUSE_IP = {
  tokenId: 1,
  ipId: "0x87826d1823eC2B21Bd92EF64EDe9F2a5399234CF",
  licenseTermsId: 25,
  royaltyVault: "0xcAd1D05C4829603C52d45fBfFEC8447DcA5eD959",
  revSharePct: GENESIS_PIL_REV_SHARE_PCT,
} as const;

export const storyAddressUrl = (addr: string) => `${STORY_EXPLORER}/address/${addr}`;

export interface CauseIP {
  tokenId: number;
  ipId: string; // Story IP Asset account
  licenseTermsId: number; // attached PIL terms id
  royaltyVault: string; // Story royalty vault accruing licensing income
  backerShare: string; // Polygon CauseRoyaltyShare (0x0 = cause-only, no backer tranche)
  linked: boolean; // keeper has wired the Story IP + license + vault
  owner: string; // soulbound holder
}

export interface CauseIPSnapshot {
  registryName: string;
  totalCauses: number;
  genesis: CauseIP | null; // token #1 — the C4C Fund itself
}

const contractAt = (address: string) =>
  getContract({ client: thirdwebClient, chain: storyChain, address });

/**
 * Read the live CauseIPNFT registry on Story L1. Returns null when thirdweb isn't
 * configured so callers fall back gracefully; never fabricates data.
 */
export async function getCauseIPSnapshot(): Promise<CauseIPSnapshot | null> {
  if (!thirdwebConfigured) return null;

  const registry = contractAt(CAUSE_IPNFT);
  const [registryName, totalRaw] = await Promise.all([
    readContract({ contract: registry, method: "function name() view returns (string)", params: [] }),
    readContract({ contract: registry, method: "function totalMinted() view returns (uint256)", params: [] }),
  ]);
  const totalCauses = Number(totalRaw);

  let genesis: CauseIP | null = null;
  if (totalCauses >= 1) {
    const [story, owner] = await Promise.all([
      readContract({
        contract: registry,
        method:
          "function storyIP(uint256) view returns (address ipId, uint256 licenseTermsId, address royaltyVault, address rtToken, address backerShare, bool linked)",
        params: [1n],
      }),
      readContract({ contract: registry, method: "function ownerOf(uint256) view returns (address)", params: [1n] }),
    ]);
    genesis = {
      tokenId: 1,
      ipId: story[0],
      licenseTermsId: Number(story[1]),
      royaltyVault: story[2],
      backerShare: story[4],
      linked: story[5],
      owner,
    };
  }

  return { registryName, totalCauses, genesis };
}
