// Deployed contracts the site talks to (all verified on Sourcify, 2026-12-03).
import { getContract } from "thirdweb";
import { arbitrum, polygon } from "thirdweb/chains";
import { thirdwebClient } from "./c4c";

/** Polygon: USDC donations go through this router: 97.5% to the charity, 2.5% to the treasury Safe. */
export const DONATION_ROUTER = "0x0c7401acDde45f81060c6B9e5bf8b0DB21dAe15d";
export const DONATION_FEE_BPS = 250;
import { CHARITY_CLAIMS } from "./addresses";
export { CHARITY_CLAIMS };
export const CLAIM_DISCOUNT_MIN_LOCKED = 1_000_000;

import { ARB_GOVERNANCE } from "./addresses";
export { ARB_GOVERNANCE };

/** Arbitrum: the new C4C, the lock and the Founder Pass. */
import { ARB_C4C, C4C_LOCK, FOUNDER_PASS } from "./addresses";
export { ARB_C4C, C4C_LOCK, FOUNDER_PASS };
export const FOUNDER_PASS_SUPPLY = 70;

export const arbitrumChain = arbitrum;

export const claimsContract = () => getContract({ client: thirdwebClient, chain: arbitrum, address: CHARITY_CLAIMS });
export const routerContract = () => getContract({ client: thirdwebClient, chain: polygon, address: DONATION_ROUTER });
export const arbC4CContract = () => getContract({ client: thirdwebClient, chain: arbitrum, address: ARB_C4C });
export const lockContract = () => getContract({ client: thirdwebClient, chain: arbitrum, address: C4C_LOCK });
export const passContract = () => getContract({ client: thirdwebClient, chain: arbitrum, address: FOUNDER_PASS });

/** The split for a USDC amount in base units, rounding the fee down like the contract does. */
export function splitUsdc(raw: bigint) {
  const fee = (raw * BigInt(DONATION_FEE_BPS)) / 10_000n;
  return { fee, toCharity: raw - fee };
}

export const FOUNDER_TIERS = [
  { name: "Lions Mane", count: 44 },
  { name: "Crypto Val", count: 18 },
  { name: "AfricAid", count: 5 },
  { name: "Causes Collective", count: 3 },
] as const;

export const explorer = {
  polygonTx: (h: string) => `https://polygonscan.com/tx/${h}`,
  baseTx: (h: string) => `https://basescan.org/tx/${h}`,
  btcTx: (h: string) => `https://mempool.space/tx/${h}`,
  arbTx: (h: string) => `https://arbiscan.io/tx/${h}`,
  arbAddress: (a: string) => `https://arbiscan.io/address/${a}`,
};
