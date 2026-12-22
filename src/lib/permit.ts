// EIP-2612 permits for native USDC on Arbitrum One, so a gift is one signature and one transaction
// (CharityClaims.donateWithPermit) instead of an approval and then a gift.
// Domain checked against the chain on 2026-12-22: name "USD Coin", version "2", DOMAIN_SEPARATOR
// 0x08d11903f8419e68b1b8721bcbe2e9fc68569122a77ef18c216f10b3b5112c78.
import { readContract } from "thirdweb";
import type { Account } from "thirdweb/wallets";
import { ARBITRUM_CHAIN_ID } from "./c4c";
import { USDC_ADDRESS, getTokenContract } from "./tokens";

export interface Permit { deadline: bigint; v: number; r: `0x${string}`; s: `0x${string}` }

/** Signs a USDC permit letting `spender` take exactly `value` from `account`, valid for 30 minutes. */
export async function signUsdcPermit(account: Account, spender: string, value: bigint, usdc = getTokenContract(USDC_ADDRESS)): Promise<Permit> {
  const nonce = await readContract({
    contract: usdc,
    method: "function nonces(address owner) view returns (uint256)",
    params: [account.address],
  });
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 30 * 60);
  const sig = await account.signTypedData({
    domain: { name: "USD Coin", version: "2", chainId: ARBITRUM_CHAIN_ID, verifyingContract: USDC_ADDRESS as `0x${string}` },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "spender", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Permit",
    message: { owner: account.address as `0x${string}`, spender: spender as `0x${string}`, value, nonce, deadline },
  });
  return splitSig(sig, deadline);
}

/** A 65-byte signature as (v, r, s). Throws on anything else (a smart-account signature can't be split). */
export function splitSig(sig: string, deadline: bigint): Permit {
  const hex = sig.startsWith("0x") ? sig.slice(2) : sig;
  if (hex.length !== 130) throw new Error("not a plain signature");
  let v = parseInt(hex.slice(128, 130), 16);
  if (v < 27) v += 27;
  return { deadline, v, r: `0x${hex.slice(0, 64)}`, s: `0x${hex.slice(64, 128)}` };
}
