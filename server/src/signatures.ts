// Signed-message helpers for charity payout wallets.
import { recoverMessageAddress, type Hex } from "viem";

/** The message a charity signs to prove a payout wallet (same text c4c-verify-api checks). */
export const ownershipMessage = (nonce: string) =>
  `Crypto 4 a Cause — I control this wallet and authorize it to receive donations.\nNonce: ${nonce}`;

export async function signerOf(message: string, signature: string): Promise<string | null> {
  try {
    return (await recoverMessageAddress({ message, signature: signature as Hex })).toLowerCase();
  } catch {
    return null;
  }
}
