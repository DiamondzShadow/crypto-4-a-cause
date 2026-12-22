// The signed-in donor's gifts: where each one is (confirming, waiting for the charity to claim, claimed, taken back)
// with its transaction. A USDC gift its charity hasn't claimed within a year can be taken back here, by the wallet
// that gave it (CharityClaims.reclaim).
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Gift, Loader2, Undo2 } from "lucide-react";
import { useActiveAccount, useActiveWalletChain, useSwitchActiveWalletChain } from "thirdweb/react";
import { prepareContractCall, sendAndConfirmTransaction } from "thirdweb";
import { api, type MyDonation } from "@/lib/api";
import { ARBITRUM_CHAIN_ID, arbitrumChain, thirdwebConfigured } from "@/lib/c4c";
import { claimsContract } from "@/lib/contracts";
import WalletButton from "@/components/site/WalletButton";

const YEAR_MS = 365 * 24 * 3_600_000;
const txUrl = (d: MyDonation) =>
  d.chain_id === ARBITRUM_CHAIN_ID ? `https://arbiscan.io/tx/${d.tx_hash}` : d.chain_id === 8453 ? `https://basescan.org/tx/${d.tx_hash}` : `https://polygonscan.com/tx/${d.tx_hash}`;
const amountText = (d: MyDonation) =>
  d.symbol === "USDC" ? `$${d.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC` : `${d.amount.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${d.symbol}`;
const reclaimAt = (d: MyDonation) => new Date(d.created_at).getTime() + YEAR_MS;
const canTakeBack = (d: MyDonation) => d.claim_state === "waiting" && Date.now() >= reclaimAt(d);

function statusOf(d: MyDonation): { text: string; tone: string } {
  if (d.status === "pending") return { text: "Confirming", tone: "text-muted-foreground" };
  if (d.status === "failed") return { text: "Not found on-chain", tone: "text-destructive" };
  if (d.claim_state === "waiting") return { text: "Waiting for the charity to claim", tone: "text-[#8A5A00]" };
  if (d.claim_state === "claimed") return { text: "Claimed by the charity", tone: "text-accent" };
  if (d.claim_state === "reclaimed") return { text: "Taken back by you", tone: "text-muted-foreground" };
  return { text: "Received by the charity", tone: "text-accent" };
}

const DonorGifts = () => {
  const qc = useQueryClient();
  const account = useActiveAccount();
  const chain = useActiveWalletChain();
  const switchChain = useSwitchActiveWalletChain();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const gifts = useQuery({ queryKey: ["my-donations"], queryFn: () => api.myDonations(), staleTime: 30_000 });
  const charities = useQuery({ queryKey: ["charities-all-with-tests"], queryFn: () => api.charities(undefined, true), staleTime: 300_000 });
  const names = new Map((charities.data ?? []).map((c) => [c.id, c.organization_name]));
  const rows = gifts.data ?? [];

  // Gifts that can be taken back now, from the wallet that's connected (only the giving wallet can).
  const mine = (d: MyDonation) => !!account && d.from_address.toLowerCase() === account.address.toLowerCase();
  const takeBack = rows.filter((d) => canTakeBack(d) && mine(d) && d.claim_gift_id);
  const takeBackElsewhere = rows.filter((d) => canTakeBack(d) && !mine(d));

  const reclaim = async () => {
    if (!account || !takeBack.length) return;
    setMsg(null);
    setBusy(true);
    try {
      const tx = prepareContractCall({
        contract: claimsContract(),
        method: "function reclaim(uint256[] ids)",
        params: [takeBack.slice(0, 200).map((d) => BigInt(d.claim_gift_id!))],
      });
      const r = await sendAndConfirmTransaction({ account, transaction: tx });
      setMsg({ ok: true, text: `Taken back to your wallet. Transaction ${r.transactionHash}` });
      await qc.invalidateQueries({ queryKey: ["my-donations"] });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg({ ok: false, text: /reject|denied|cancel/i.test(m) ? "Canceled. Nothing was moved." : m.slice(0, 200) });
    } finally {
      setBusy(false);
    }
  };

  if (gifts.isLoading) {
    return (
      <div className="flex items-center gap-2 border-t border-ed-ink pt-5 font-editorial text-[20px] italic text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading your gifts…
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div className="border-t border-ed-ink pt-5">
        <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your gifts</p>
        <h3 className="m-0 mt-3 font-editorial text-[44px] leading-[1.05] text-foreground">Nothing given yet.</h3>
        <p className="m-0 mb-6 mt-3 max-w-md text-[16px] text-muted-foreground">Give in USDC, C4C or Bitcoin to a verified charity. Each gift shows up here with where it is.</p>
        <Link to="/donate" className="text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Choose a charity →</Link>
      </div>
    );
  }

  return (
    <div className="border-t border-ed-ink pt-5 ">
      <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your gifts</p>
      <h3 className="m-0 mb-3 mt-2 font-editorial text-[44px] leading-[1.05] text-foreground">Where each gift is.</h3>
      <p className="mb-5 text-sm text-muted-foreground">
        USDC gifts wait for the charity to claim them. If a charity hasn't claimed a gift after a year, you can take it back here.
      </p>

      {(takeBack.length > 0 || takeBackElsewhere.length > 0) && (
        <div className="mb-6 border-l-2 border-ed-brand pl-5 text-[15px] text-[#3A352F]">
          <p className="m-0 font-editorial text-[24px] leading-tight text-ed-ink">
            {takeBack.length + takeBackElsewhere.length === 1 ? "One gift hasn't" : `${takeBack.length + takeBackElsewhere.length} gifts haven't`} been claimed in a year, so you can take {takeBack.length + takeBackElsewhere.length === 1 ? "it" : "them"} back.
          </p>
          {takeBackElsewhere.length > 0 && (
            <p className="mb-0 mt-1">
              Only the wallet that gave can take a gift back. Connect {[...new Set(takeBackElsewhere.map((d) => d.from_address))].join(" or ")} to do it.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {!thirdwebConfigured ? null : !account ? (
              <WalletButton chain={arbitrumChain} />
            ) : takeBack.length > 0 && chain?.id !== ARBITRUM_CHAIN_ID ? (
              <button type="button" onClick={() => switchChain(arbitrumChain)} className="bg-ed-brand px-5 py-3 font-medium text-white hover:bg-[#24402F]">
                Switch to Arbitrum
              </button>
            ) : takeBack.length > 0 ? (
              <button type="button" disabled={busy} onClick={reclaim} className="inline-flex items-center gap-2 bg-ed-brand px-5 py-3 font-medium text-white hover:bg-[#24402F] disabled:opacity-50">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Undo2 className="h-4 w-4" aria-hidden="true" />}
                Take back {takeBack.length === 1 ? "this gift" : `${takeBack.length} gifts`}
              </button>
            ) : null}
          </div>
        </div>
      )}
      {msg && <p className={`mb-4 break-all text-sm ${msg.ok ? "text-accent" : "text-destructive"}`}>{msg.text}</p>}

      <ul className="m-0 list-none divide-y divide-ed-line border-y border-ed-line p-0">
        {rows.map((d) => {
          const st = statusOf(d);
          return (
            <li key={d.id} className="flex flex-wrap items-baseline justify-between gap-3 py-4">
              <div className="min-w-0">
                <p className="m-0 font-editorial text-[22px] leading-tight text-foreground">
                  {amountText(d)} to {names.get(d.charity_application_id) ?? "a charity"}
                </p>
                <p className="m-0 text-xs text-muted-foreground">
                  {new Date(d.created_at).toLocaleDateString()}
                  {d.claim_state === "waiting" && !canTakeBack(d) ? ` · you can take it back from ${new Date(reclaimAt(d)).toLocaleDateString()} if it isn't claimed` : ""}
                </p>
              </div>
              <div className="flex items-center gap-4">
                <span className={`text-sm font-semibold ${st.tone}`}>{st.text}</span>
                <a href={txUrl(d)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">
                  Transaction <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default DonorGifts;
