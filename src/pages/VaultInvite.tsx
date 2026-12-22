// A backup person opens the invite link on their own device: sign in, unlock the invite's words here with the one-time
// key in the link's #fragment (never sent to the server), lock them to their own Face ID, and accept. The vault's key
// holder then confirms them.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { vaultAccount } from "@/lib/btcVault";
import { deviceLabel, lockWithNewPasskey, openInvite, passkeyLockSupport } from "@/lib/vaultKeyLock";
import { useAuth } from "@/hooks/useAuth";
import SitePage from "@/components/site/SitePage";
import { Folio, wrap } from "@/components/site/editorial";
import { primaryBtn } from "@/components/VaultKeys";

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

const VaultInvite = () => {
  const { id = "" } = useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const secret = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
  const inv = useQuery({ queryKey: ["vault-invite", id], queryFn: () => api.vaultInvite(id), enabled: !!user && !!id, retry: false });
  const [supported, setSupported] = useState<boolean | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => { void passkeyLockSupport().then(setSupported); }, []);

  const signIn = () => { sessionStorage.setItem("c4c:return-to", `/vault-invite/${id}#${secret}`); navigate("/auth"); };
  const accept = async () => {
    if (!inv.data) return;
    setErr(""); setBusy(true);
    try {
      const words = await openInvite(secret, inv.data.iv, inv.data.ct);
      if (vaultAccount(words).xpub !== inv.data.xpub) throw new Error("This invite doesn't match its vault. Ask for a new one.");
      const locked = await lockWithNewPasskey(words, { name: user?.email ?? user?.wallets[0] ?? inv.data.name, displayName: inv.data.organization_name }, deviceLabel());
      const r = await api.acceptVaultInvite(id, locked);
      setDone(r.organization_name);
    } catch (e) {
      setErr(/NotAllowedError|abort|cancel/i.test(String((e as Error)?.name) + errText(e)) ? "Face ID was canceled. Try again." : errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SitePage>
      <section className={`${wrap} max-w-[880px] py-16`}>
        <Folio>Bitcoin vault · Backup person</Folio>
        {done ? (
          <>
            <h1 className="m-0 mt-4 font-editorial text-[48px] leading-[1] text-ed-ink md:text-[64px]">You’re added.</h1>
            <p className="m-0 mt-6 max-w-[600px] text-[17px] leading-relaxed text-ed-muted">
              Your Face ID now opens {done}’s Bitcoin vault. Once its key holder confirms you, you’ll be able to claim from it on your vault page.
            </p>
            <Link to="/auth" className="mt-8 inline-block text-[15px] font-medium text-ed-brand underline underline-offset-4">Go to your account →</Link>
          </>
        ) : !secret ? (
          <p className="m-0 mt-6 text-[17px] text-destructive">This invite link is incomplete. Ask for the whole link again, including the part after #.</p>
        ) : loading ? (
          <Loader2 className="mt-6 h-5 w-5 animate-spin" aria-label="Loading" />
        ) : !user ? (
          <>
            <h1 className="m-0 mt-4 font-editorial text-[48px] leading-[1] text-ed-ink md:text-[64px]">You’re invited to a Bitcoin vault.</h1>
            <p className="m-0 mt-6 max-w-[600px] text-[17px] leading-relaxed text-ed-muted">Sign in or create an account first. It’s the account you’ll use to claim from the vault.</p>
            <button type="button" onClick={signIn} className={`${primaryBtn} mt-8`}>Sign in to continue  →</button>
          </>
        ) : inv.isLoading ? (
          <Loader2 className="mt-6 h-5 w-5 animate-spin" aria-label="Loading" />
        ) : inv.error ? (
          <p className="m-0 mt-6 text-[17px] text-destructive">{errText(inv.error)}</p>
        ) : inv.data ? (
          <>
            <h1 className="m-0 mt-4 font-editorial text-[48px] leading-[1] text-ed-ink md:text-[64px]">Become a backup person for {inv.data.organization_name}.</h1>
            <p className="m-0 mt-6 max-w-[620px] text-[17px] leading-relaxed text-ed-muted">
              {inv.data.name}, adding your Face ID gives you your own way into this organization’s Bitcoin vault. If its key holder loses access, you can
              still claim with Crypto 4 A Cause’s co-signature. The vault’s key is unlocked only in this browser and locked to your passkey; it’s never sent to our server.
            </p>
            {supported === false ? (
              <p className="m-0 mt-8 text-[15px] text-destructive">This browser can’t lock a key to a passkey. Open the link in a current Chrome, Edge or Safari (iOS 18 or macOS 15 and later).</p>
            ) : (
              <button type="button" disabled={busy} onClick={() => void accept()} className={`${primaryBtn} mt-8`}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Add my Face ID  →
              </button>
            )}
            {err && <p className="m-0 mt-4 text-sm text-destructive" role="alert">{err}</p>}
            <p className="m-0 mt-6 text-[13px] text-ed-muted">Signed in as {user.email ?? user.wallets[0]}. This invite expires {new Date(inv.data.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.</p>
          </>
        ) : null}
      </section>
    </SitePage>
  );
};

export default VaultInvite;
