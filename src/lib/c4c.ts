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
/**
 * Gas sponsorship for the site's own wallet on Arbitrum (EIP-7702: the wallet keeps its address and our thirdweb
 * project pays its gas). Off unless the build sets VITE_SPONSOR_GAS_ARBITRUM=1, which needs sponsorship switched on
 * for Arbitrum One in the thirdweb dashboard, limited to the USDC, C4C and CharityClaims contracts.
 */
export const SPONSOR_GAS_ARBITRUM = import.meta.env.VITE_SPONSOR_GAS_ARBITRUM === "1";

/** The site's own wallet (email, Google or a passkey). One instance, so "Give with Face ID" and the wallet menu
 *  connect the same wallet. */
export const IN_APP_WALLET = inAppWallet({
  auth: { options: ["email", "google", "passkey"] },
  ...(SPONSOR_GAS_ARBITRUM ? { executionMode: { mode: "EIP7702" as const, sponsorGas: true } } : {}),
});

/**
 * Coinbase Smart Wallet in passkey-only mode: a smart-contract wallet on Arbitrum whose owner is the person's own
 * passkey, checked by the wallet's contract on chain. Nobody else holds a key, not thirdweb and not Crypto 4 A Cause.
 * Offered as "own your key" under Give with Face ID; the Coinbase entry in SITE_WALLETS stays as it was, so people
 * using the Coinbase Wallet app keep their usual wallet.
 */
export const COINBASE_SMART_WALLET = createWallet("com.coinbase.wallet", {
  walletConfig: { options: "smartWalletOnly" },
  appMetadata: { name: "Crypto 4 A Cause", url: "https://crypto4ac.com" },
  chains: [arbitrum],
});

export const SITE_WALLETS = [
  IN_APP_WALLET,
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
  "b1c4d85a2601e8268c98039ccb1de1db"; // owner 12-22: the working key (6c3c… returns 401)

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
