// Request a new payout wallet: the charity connects the new wallet and signs with it; a reviewer confirms by phone
// and approves the switch (server: POST /applications/:id/wallet-change, then /admin/.../wallet-change).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useActiveAccount } from "thirdweb/react";
import { api } from "@/lib/api";
import { arbitrumChain, thirdwebConfigured } from "@/lib/c4c";
import { ownershipMessage } from "@/lib/verify";
import WalletButton from "@/components/site/WalletButton";

const WalletChange = ({ application }: { application: { id: string; status: string; wallet_address?: string | null } }) => {
  const qc = useQueryClient();
  const account = useActiveAccount();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const q = useQuery({ queryKey: ["app-checks", application.id], queryFn: () => api.applicationChecks(application.id), staleTime: 30_000 });
  const payout = (application.wallet_address ?? "").toLowerCase();
  const connected = account?.address.toLowerCase() ?? "";

  const request = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const n = crypto.randomUUID();
      const signature = await account!.signMessage({ message: ownershipMessage(n) });
      await api.requestWalletChange(application.id, { wallet: account!.address, nonce: n, signature });
      setMsg({ ok: true, text: "Requested. We’ll call the number on file before we switch it." });
      await qc.invalidateQueries({ queryKey: ["app-checks", application.id] });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg({ ok: false, text: /reject|denied|cancel/i.test(m) ? "Canceled." : m });
    } finally {
      setBusy(false);
    }
  };

  if (application.status !== "approved" || !thirdwebConfigured) {
    return <p className="m-0 text-[15px] text-ed-muted">You can change your payout wallet once your charity is approved.</p>;
  }
  if (q.data?.pending_wallet) {
    return (
      <div>
        <p className="m-0 font-editorial text-[24px] leading-tight">A switch is waiting for our review.</p>
        <p className="m-0 mt-2 break-all font-mono text-[13px] text-ed-ink">New wallet {q.data.pending_wallet}</p>
        <p className="m-0 mt-2 text-[14px] text-ed-muted">We call the number on file before we switch it, so no one can redirect your gifts.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="m-0 max-w-[620px] text-[16px] leading-[1.65] text-[#3A352F]">
        Lost access, or moving to a wallet your organization controls? Connect the new wallet and sign with it. We call the number on
        file, then switch. USDC gifts already waiting stay claimable by the wallet they were given to.
      </p>
      {!account ? (
        <WalletButton chain={arbitrumChain} />
      ) : connected === payout ? (
        <p className="m-0 text-[15px] text-ed-muted">The wallet connected now is your current payout wallet. Connect the new one.</p>
      ) : (
        <div className="space-y-4 border-y border-ed-line py-5">
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">New wallet</p>
          <p className="m-0 break-all font-mono text-[14px]">{account.address}</p>
          <label className="flex items-center gap-3 text-[15px]">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-4 w-4 accent-[#2E4F3F]" />
            This is our organization’s new payout wallet
          </label>
          <button type="button" disabled={busy || !sure} onClick={request}
            className="inline-flex items-center gap-3 bg-ed-brand px-6 py-4 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:opacity-50">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Sign and request the change <span aria-hidden="true">→</span>
          </button>
        </div>
      )}
      {msg && <p className={`m-0 text-[15px] ${msg.ok ? "text-ed-brand" : "text-destructive"}`}>{msg.text}</p>}
    </div>
  );
};

export default WalletChange;
