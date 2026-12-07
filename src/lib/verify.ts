// Charity verification goes through c4c-api (/api), which calls c4c-verify-api with its shared secret on behalf of
// the signed-in owner of the application. The browser never calls the verification service directly.
import { api } from "./api";

// Must match ownershipMessage in server/src/charityChecks.ts and c4c-verify-api.
export const ownershipMessage = (nonce: string) =>
  `Crypto 4 a Cause — I control this wallet and authorize it to receive donations.\nNonce: ${nonce}`;


/** Record the payout wallet's ownership signature for an application (it must be the application's own wallet). */
export const verifyWallet = (applicationId: string, nonce: string, signature: string) => api.walletProof(applicationId, nonce, signature);

/** Start Sumsub business verification for an application; returns a WebSDK token. */
export const kybToken = (applicationId: string) => api.kybToken(applicationId);
