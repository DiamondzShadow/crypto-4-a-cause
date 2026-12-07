import { createThirdwebClient, getContract } from "thirdweb";
import { arbitrum, polygon } from "thirdweb/chains";
import { createWallet, inAppWallet } from "thirdweb/wallets";

// C4C — "Crypto 4 A Cause Fund", verified thirdweb TokenERC20 on Polygon.
// 18 decimals, fixed supply, ownerless. Any holder can transfer().
import { C4C_ADDRESS } from "./addresses";
export { C4C_ADDRESS };
export const C4C_DECIMALS = 18;
export const POLYGON_CHAIN_ID = 137;

export const polygonChain = polygon;
/** Arbitrum One: where C4C, the lock, Founder Passes and USDC gifts live now. */
export const ARBITRUM_CHAIN_ID = 42161;
export const arbitrumChain = arbitrum;

/**
 * Wallets the site offers. First: a wallet made right here with email, Google or a passkey (thirdweb's in-app
 * wallet), for a charity or donor who has none. Its key is held by thirdweb's service under the user's own login;
 * Crypto 4 A Cause never has access to it. Then the usual browser and mobile wallets.
 */
export const SITE_WALLETS = [
  inAppWallet({ auth: { options: ["email", "google", "passkey"] } }),
  createWallet("io.metamask"),
  createWallet("com.coinbase.wallet"),
  createWallet("me.rainbow"),
  createWallet("io.rabby"),
];

// Thirdweb client. Requires VITE_THIRDWEB_CLIENT_ID in the environment (set it in the
// Lovable project env). createThirdwebClient throws if no clientId/secretKey is provided
// (an empty string still throws), and this module is imported at app startup — so we
// guard rather than construct unconditionally, to avoid white-screening the whole app
// on a misconfigured deploy. Consumers should check `thirdwebConfigured` first.
// Thirdweb clientId is a publishable identifier (safe to ship in client code).
const THIRDWEB_CLIENT_ID =
  (import.meta.env.VITE_THIRDWEB_CLIENT_ID as string | undefined) ||
  "6c3c7d848f86732335dd6e8cb30eb2aa";

export const thirdwebConfigured = !!THIRDWEB_CLIENT_ID;

export const thirdwebClient = THIRDWEB_CLIENT_ID
  ? createThirdwebClient({ clientId: THIRDWEB_CLIENT_ID })
  : (null as unknown as ReturnType<typeof createThirdwebClient>);

export const getC4CContract = () => {
  if (!thirdwebClient) {
    throw new Error("Thirdweb is not configured: set VITE_THIRDWEB_CLIENT_ID");
  }
  return getContract({
    client: thirdwebClient,
    chain: polygon,
    address: C4C_ADDRESS,
  });
};
