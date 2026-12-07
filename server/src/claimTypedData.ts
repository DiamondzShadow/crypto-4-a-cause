// The EIP-712 message a charity signs to claim USDC gifts from CharityClaims, shared by the site (which asks the
// wallet to sign it) and the server (which checks it in tests). It must match CharityClaims.claimDigest exactly:
//   Claim(address charity,bytes32 idsHash,address to,uint256 nonce,uint256 deadline)
//   idsHash = keccak256(abi.encodePacked(uint256[] ids))  (each id as a 32-byte word)
//
// No library imports: the site passes thirdweb's keccak256 and the server viem's, so both build the same message.
type Hex = `0x${string}`;
type Address = `0x${string}`;
export type Keccak = (data: Hex) => Hex;

export const CLAIM_DOMAIN_NAME = "C4C CharityClaims";
export const CLAIM_DOMAIN_VERSION = "1";

export const CLAIM_TYPES = {
  Claim: [
    { name: "charity", type: "address" },
    { name: "idsHash", type: "bytes32" },
    { name: "to", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** abi.encodePacked(uint256[]): each id as a 32-byte word, back to back. */
export const packIds = (ids: bigint[]): Hex => `0x${ids.map((x) => x.toString(16).padStart(64, "0")).join("")}`;
export const idsHash = (ids: bigint[], keccak: Keccak): Hex => keccak(packIds(ids));

export function claimTypedData(
  p: { chainId: number; contract: Address; charity: Address; ids: bigint[]; to: Address; nonce: bigint; deadline: bigint },
  keccak: Keccak,
) {
  return {
    domain: { name: CLAIM_DOMAIN_NAME, version: CLAIM_DOMAIN_VERSION, chainId: p.chainId, verifyingContract: p.contract },
    types: CLAIM_TYPES,
    primaryType: "Claim" as const,
    message: { charity: p.charity, idsHash: idsHash(p.ids, keccak), to: p.to, nonce: p.nonce, deadline: p.deadline },
  };
}
