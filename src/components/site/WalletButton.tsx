import type { Chain } from "thirdweb";
import { ConnectButton } from "thirdweb/react";
import { SITE_WALLETS, thirdwebClient, thirdwebConfigured } from "@/lib/c4c";

/** The site's wallet button: thirdweb's ConnectButton in the brand style, on the given chain. */
const WalletButton = ({ chain }: { chain: Chain }) =>
  thirdwebConfigured ? (
    <ConnectButton
      client={thirdwebClient}
      chain={chain}
      chains={[chain]}
      wallets={SITE_WALLETS}
      theme="light"
      connectButton={{
        label: "Connect wallet",
        style: { background: "#0B3B2E", color: "#FFFFFF", borderRadius: 6, fontWeight: 600, fontSize: 14, minWidth: 0, padding: "10px 16px", height: "auto" },
      }}
      detailsButton={{ style: { borderRadius: 6 } }}
    />
  ) : null;

export default WalletButton;
