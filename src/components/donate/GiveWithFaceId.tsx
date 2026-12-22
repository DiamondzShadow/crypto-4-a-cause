// "Give with Face ID": signs in to the site's own wallet with a passkey (Face ID, Touch ID, Windows Hello or a
// security key), or makes one, in a single step. No app and no seed phrase. The wallet's key is held by thirdweb's
// service under the passkey; Crypto 4 A Cause never has it. Falls back to the usual wallet button when the browser
// has no passkeys.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useConnect } from "thirdweb/react";
import { hasStoredPasskey } from "thirdweb/wallets/in-app";
import { COINBASE_SMART_WALLET, IN_APP_WALLET, arbitrumChain, thirdwebClient } from "@/lib/c4c";

const passkeysAvailable = () => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

export default function GiveWithFaceId({ fallback }: { fallback: React.ReactNode }) {
  const { connect, isConnecting } = useConnect();
  const [known, setKnown] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    hasStoredPasskey(thirdwebClient).then(setKnown).catch(() => setKnown(false));
  }, []);

  if (!passkeysAvailable()) return <>{fallback}</>;

  const go = (type: "sign-in" | "sign-up") => {
    setError(null);
    connect(async () => {
      await IN_APP_WALLET.connect({ client: thirdwebClient, chain: arbitrumChain, strategy: "passkey", type, passkeyName: "Crypto 4 A Cause" });
      return IN_APP_WALLET;
    }).catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/abort|cancel|not allowed|NotAllowed/i.test(msg) ? "Face ID was canceled. Nothing was sent." : "That didn't work. Try again, or use another wallet below.");
    });
  };
  const first = known ? "sign-in" : "sign-up";
  // Own your key: Coinbase Smart Wallet, whose only owner is the person's passkey, checked by its contract on Arbitrum.
  const ownKey = () => {
    setError(null);
    connect(async () => {
      await COINBASE_SMART_WALLET.connect({ client: thirdwebClient, chain: arbitrumChain });
      return COINBASE_SMART_WALLET;
    }).catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/abort|cancel|reject|denied|closed/i.test(msg) ? "Canceled. Nothing was sent." : "Coinbase Smart Wallet didn't open. Try again, or use another wallet below.");
    });
  };

  return (
    <div>
      <button type="button" onClick={() => go(first)} disabled={isConnecting || known === null}
        className="flex w-full items-center justify-between gap-4 bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60">
        <span className="inline-flex items-center gap-2">{isConnecting && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}Give with Face ID</span>
        <span className="font-editorial text-[24px] italic" aria-hidden="true">→</span>
      </button>
      <p className="m-0 mt-3 text-[13px] leading-[1.6] text-ed-muted">
        {known ? "Signs in with the passkey you used here before." : "Makes a wallet that opens with your face or fingerprint. No app, no seed phrase."}{" "}
        {!known && (
          <button type="button" onClick={() => go("sign-in")} disabled={isConnecting} className="text-ed-ink underline decoration-ed-line underline-offset-2">
            I already have one
          </button>
        )}
      </p>
      <div className="mt-5 border-t border-ed-line pt-4">
        <button type="button" onClick={ownKey} disabled={isConnecting}
          className="flex w-full items-center justify-between gap-4 border border-ed-ink px-6 py-4 text-left text-[16px] font-medium text-ed-ink hover:bg-ed-ink hover:text-ed-bg disabled:cursor-not-allowed disabled:opacity-60">
          <span>Own your key: Coinbase Smart Wallet</span>
          <span className="font-editorial text-[22px] italic" aria-hidden="true">→</span>
        </button>
        <p className="m-0 mt-2 text-[13px] leading-[1.6] text-ed-muted">
          A passkey wallet only you can open. Your passkey is its one owner, checked by the wallet’s own contract on Arbitrum; nobody else holds a key, not even us. You approve the USDC, then send the gift, and pay a small network fee.
        </p>
      </div>
      {error && <p role="alert" className="m-0 mt-2 text-[13px] text-[#9B2C1F]">{error}</p>}
      <div className="mt-5 border-t border-ed-line pt-4">
        <p className="m-0 mb-3 text-[13px] text-ed-muted">Or use another wallet</p>
        {fallback}
      </div>
    </div>
  );
}
