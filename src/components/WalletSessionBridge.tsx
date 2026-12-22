// Lets sign-out (in useAuth, which sits outside the thirdweb provider) disconnect the connected thirdweb wallet, so a
// still-connected wallet can't sign the visitor straight back in.
import { useEffect } from "react";
import { useActiveWallet, useDisconnect } from "thirdweb/react";
import { registerWalletDisconnect } from "@/hooks/useAuth";

export default function WalletSessionBridge() {
  const wallet = useActiveWallet();
  const { disconnect } = useDisconnect();
  useEffect(() => registerWalletDisconnect(wallet ? () => disconnect(wallet) : null), [wallet, disconnect]);
  return null;
}
