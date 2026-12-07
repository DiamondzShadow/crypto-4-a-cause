import { getContract, readContract } from "thirdweb";
import { thirdwebClient, thirdwebConfigured, polygonChain, arbitrumChain, C4C_ADDRESS } from "./c4c";

// Assets a donor can give in, both on Arbitrum One: native USDC (it waits in CharityClaims until the charity claims
// it) and the new C4C (straight to the charity, no fee).
export const USDC_ADDRESS = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"; // native USDC (Arbitrum One)
export const USDC_DECIMALS = 6;
export const ARB_C4C_ADDRESS = "0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D";

export interface DonationAsset {
  symbol: string;
  label: string;
  address: string;
  decimals: number;
}

export const DONATION_ASSETS: DonationAsset[] = [
  { symbol: "C4C", label: "C4C token", address: ARB_C4C_ADDRESS, decimals: 18 },
  { symbol: "USDC", label: "USDC · stablecoin", address: USDC_ADDRESS, decimals: USDC_DECIMALS },
];

export const getTokenContract = (address: string) =>
  getContract({ client: thirdwebClient, chain: arbitrumChain, address });

export interface AssetBalance extends DonationAsset {
  balance: number; // human-readable token balance
}

/** Live on-chain balances of `address` for every donation asset (C4C + USDC). Null-safe. */
export async function getWalletBalances(address: string): Promise<AssetBalance[] | null> {
  if (!thirdwebConfigured || !address) return null;
  return Promise.all(
    DONATION_ASSETS.map(async (a) => {
      const raw = await readContract({
        contract: getTokenContract(a.address),
        method: "function balanceOf(address) view returns (uint256)",
        params: [address],
      }).catch(() => 0n);
      return { ...a, balance: Number(raw) / 10 ** a.decimals };
    }),
  );
}

export interface C4CTokenStats {
  totalSupply: number;
  decimals: number;
}

/** Live on-chain $C4C facts — total supply + decimals read straight from the contract. No mocks. */
export async function getC4CTokenStats(): Promise<C4CTokenStats | null> {
  if (!thirdwebConfigured) return null;
  try {
    // The original C4C on Polygon (the token tracker describes it).
    const contract = getContract({ client: thirdwebClient, chain: polygonChain, address: C4C_ADDRESS });
    const [raw, decimals] = await Promise.all([
      readContract({ contract, method: "function totalSupply() view returns (uint256)", params: [] }),
      readContract({ contract, method: "function decimals() view returns (uint8)", params: [] }),
    ]);
    const dec = Number(decimals);
    return { totalSupply: Number(raw) / 10 ** dec, decimals: dec };
  } catch {
    return null;
  }
}

export { C4C_ADDRESS };
export const POLYGONSCAN = "https://polygonscan.com";
export const ARBISCAN = "https://arbiscan.io";
export const SHADOWZDEX_URL = "https://dex.diamondz.one"; // C4C ↔ USDC swap venue
