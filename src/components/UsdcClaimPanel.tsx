// A charity's USDC gifts on its dashboard. Donors' USDC waits in the CharityClaims contract on Arbitrum One under the
// charity's wallet; the charity claims it here by accepting the platform fee: 2.5%, or 2% with 1,000,000 C4C locked.
// The charity's own wallet signs the claim. By default the platform submits that signature and pays the gas, so a
// new wallet needs no ETH; the signature fixes where the money goes, so the platform can't send it anywhere else.
// The Foundation never holds the money and can't move it.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Loader2, Lock } from "lucide-react";
import { useActiveAccount, useActiveWalletChain, useSwitchActiveWalletChain } from "thirdweb/react";
import { prepareContractCall, sendAndConfirmTransaction } from "thirdweb";
import { keccak256 } from "thirdweb/utils";
import { api, type ClaimTerms, type UsdcGift } from "@/lib/api";
import { ARBITRUM_CHAIN_ID, arbitrumChain, thirdwebConfigured } from "@/lib/c4c";
import { CLAIM_DISCOUNT_MIN_LOCKED, claimsContract, explorer } from "@/lib/contracts";
import { claimTypedData } from "../../server/src/claimTypedData";
import WalletButton from "@/components/site/WalletButton";

/** Most gifts one claim settles (the contract's MAX_BATCH). */
const MAX_BATCH = 200;
const usd = (raw: bigint) => (Number(raw) / 1e6).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const c4c = (raw: string) => Number(BigInt(raw) / 10n ** 18n).toLocaleString();
const pct = (bps: number) => `${bps / 100}%`;

/** The fee each gift pays now: its own rate, lowered to the discount rate when the charity has the discount. */
const feeOf = (g: UsdcGift, t: ClaimTerms | null | undefined) => {
  const own = g.fee_bps ?? t?.fee_bps ?? 250;
  const bps = t?.has_discount && t.discount_fee_bps < own ? t.discount_fee_bps : own;
  return { bps, fee: (BigInt(g.amount_raw) * BigInt(bps)) / 10_000n };
};

const UsdcClaimPanel = ({ application }: { application: { id: string; organization_name: string; wallet_address?: string | null } }) => {
  const qc = useQueryClient();
  const account = useActiveAccount();
  const chain = useActiveWalletChain();
  const switchChain = useSwitchActiveWalletChain();
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ hash: string; toCharity: bigint; fee: bigint } | null>(null);

  const q = useQuery({
    queryKey: ["usdc-gifts", application.id],
    queryFn: () => api.usdcGifts(application.id),
    staleTime: 30_000,
  });
  if (!q.data?.enabled) return null;

  const current = (q.data.wallet ?? application.wallet_address ?? "").toLowerCase();
  const connected = account?.address.toLowerCase() ?? "";
  const wallets = q.data.wallets ?? [current];
  // Gifts are claimed by the wallet they were made to: the connected wallet if it's one of the charity's, else the current one.
  const wallet = wallets.includes(connected) ? connected : current;
  const t = q.data.terms_by_wallet?.[wallet] ?? q.data.terms;
  const allWaiting = q.data.gifts.filter((g) => g.state === "waiting");
  const waiting = allWaiting.filter((g) => (g.charity_wallet ?? current) === wallet);
  const elsewhere = allWaiting.filter((g) => (g.charity_wallet ?? current) !== wallet);
  const batch = waiting.slice(0, MAX_BATCH);
  const split = batch.map((g) => feeOf(g, t));
  const total = batch.reduce((s, g) => s + BigInt(g.amount_raw), 0n);
  const fee = split.reduce((s, x) => s + x.fee, 0n);
  const toCharity = total - fee;
  const rates = [...new Set(split.map((x) => x.bps))];
  const feeLabel = rates.length === 1 ? pct(rates[0]!) : "per gift";
  const rightWallet = account?.address.toLowerCase() === wallet;
  const onArbitrum = chain?.id === ARBITRUM_CHAIN_ID;
  const gasless = !!q.data.gasless;

  const claim = async () => {
    if (!account || !batch.length || !t || !q.data?.contract) return;
    setErr("");
    setBusy(true);
    try {
      const ids = batch.map((g) => BigInt(g.gift_id));
      if (gasless) {
        // Sign only; the platform submits it and pays the gas. The signature names these gifts and this wallet.
        const deadline = BigInt(Math.floor(Date.now() / 1000) + 30 * 60);
        const typed = claimTypedData({
          chainId: ARBITRUM_CHAIN_ID, contract: q.data.contract as `0x${string}`, charity: account.address as `0x${string}`,
          ids, to: account.address as `0x${string}`, nonce: BigInt(t.nonce), deadline,
        }, keccak256);
        const signature = await account.signTypedData(typed);
        const r = await api.claimUsdc(application.id, { ids: ids.map(String), to: account.address, deadline: deadline.toString(), signature, charity: wallet });
        setDone({ hash: r.tx_hash, toCharity: BigInt(r.to_charity_raw), fee: BigInt(r.fee_raw) });
      } else {
        const tx = prepareContractCall({
          contract: claimsContract(),
          method: "function claim(uint256[] ids, address to) returns (uint256 toCharity, uint256 fee)",
          params: [ids, account.address as `0x${string}`],
        });
        const r = await sendAndConfirmTransaction({ account, transaction: tx });
        setDone({ hash: r.transactionHash, toCharity, fee });
      }
      setAccepted(false);
      await qc.invalidateQueries({ queryKey: ["usdc-gifts", application.id] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(/reject|denied|cancel/i.test(msg) ? "Canceled. Nothing was claimed." : /Sanctioned/i.test(msg) ? "This wallet is on a sanctions list, so the claim can't be made." : msg.slice(0, 200));
    } finally {
      setBusy(false);
    }
  };

  const minLocked = t ? c4c(t.discount_min_locked) : CLAIM_DISCOUNT_MIN_LOCKED.toLocaleString();
  const lockedNow = !!t && BigInt(t.locked) > 0n && t.lock_end * 1000 > Date.now();

  return (
    <div className="border-t border-ed-ink pt-5">
      <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Waiting for you to claim · {application.organization_name}</p>
      <p className="m-0 mt-2 font-editorial text-[72px] leading-none tracking-[-0.02em] text-card-foreground md:text-[120px]">
        {waiting.length ? <>${usd(total)}<span className="ml-3 font-editorial text-[28px] italic text-accent md:text-[40px]">USDC</span></> : <span className="text-[56px] md:text-[72px]">Nothing yet</span>}
      </p>

      <p className="mt-4 text-sm text-muted-foreground">
        USDC donations wait for you in a public contract on Arbitrum, under your wallet. Only your wallet can claim them, and
        nobody else, including Crypto 4 A Cause Foundation, can move them. When you claim, the platform fee goes to the
        Foundation and the rest comes to you in the same transaction.
      </p>

      {t && (
        <div className="mt-4 flex items-start gap-2 rounded-none border border-border p-4 text-sm text-card-foreground">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          {t.has_discount ? (
            <span>
              You have {c4c(t.locked)} C4C locked until {new Date(t.lock_end * 1000).toLocaleDateString()}, so your fee is{" "}
              <strong>{pct(t.discount_fee_bps)}</strong> instead of {pct(t.fee_bps)}.
            </span>
          ) : (
            <span>
              Your fee is {pct(t.fee_bps)}. Lock {minLocked} C4C or more and it drops to {pct(t.discount_fee_bps)} for as long as the lock runs.
              {lockedNow ? ` You have ${c4c(t.locked)} C4C locked now.` : ""}{" "}
              <Link to="/lock" className="font-semibold text-accent hover:underline">Lock C4C</Link>
            </span>
          )}
        </div>
      )}

      {done && (
        <div className="mt-4 flex items-start gap-2 border-y border-ed-line bg-transparent p-4 text-sm text-card-foreground">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Claimed {usd(done.toCharity)} USDC to your wallet ({usd(done.fee)} USDC platform fee).{" "}
            <a href={explorer.arbTx(done.hash)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
              View transaction <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </span>
        </div>
      )}

      {elsewhere.length > 0 && (
        <p className="mt-4 rounded-none border border-border p-4 text-sm text-card-foreground">
          {usd(elsewhere.reduce((s, g) => s + BigInt(g.amount_raw), 0n))} USDC is waiting under{" "}
          {[...new Set(elsewhere.map((g) => g.charity_wallet ?? current))].join(" and ")}. Connect that wallet to claim it: a gift is
          claimed by the wallet it was given to.
        </p>
      )}

      {q.isLoading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading your gifts…</p>
      ) : waiting.length === 0 ? (
        <p className="mt-4 text-sm text-card-foreground">Nothing is waiting right now. New USDC gifts show up here a few seconds after they're sent.</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 border-y border-ed-line bg-transparent p-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Waiting ({batch.length} {batch.length === 1 ? "gift" : "gifts"})</p>
              <p className="font-editorial text-[24px] leading-tight text-card-foreground">{usd(total)} USDC</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Platform fee ({feeLabel})</p>
              <p className="font-editorial text-[24px] leading-tight text-card-foreground">{usd(fee)} USDC</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">You receive</p>
              <p className="font-editorial text-[24px] leading-tight text-accent">{usd(toCharity)} USDC</p>
            </div>
          </div>
          {waiting.length > batch.length && (
            <p className="mt-2 text-xs text-muted-foreground">One claim settles up to {MAX_BATCH} gifts. Claim again for the other {waiting.length - batch.length}.</p>
          )}

          <label className="mt-4 flex items-start gap-2 text-sm text-card-foreground">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1" />
            <span>
              I accept the platform fee of {usd(fee)} USDC on these gifts, as set out in the{" "}
              <a href="/legal/charities" className="font-semibold text-accent hover:underline">Charity Listing Agreement</a>.
            </span>
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!thirdwebConfigured ? null : !account ? (
              <WalletButton chain={arbitrumChain} />
            ) : !rightWallet ? (
              <p className="text-sm text-destructive">
                Connect your verified wallet {wallet} to claim. The wallet connected now isn't the one these gifts were made to.
              </p>
            ) : !gasless && !onArbitrum ? (
              <button type="button" onClick={() => switchChain(arbitrumChain)} className="rounded-none bg-[#0B3B2E] px-4 py-2.5 text-sm font-semibold text-white">
                Switch to Arbitrum
              </button>
            ) : (
              <button
                type="button"
                disabled={!accepted || busy}
                onClick={claim}
                className="inline-flex items-center gap-2 rounded-none bg-[#0B3B2E] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {busy ? (gasless ? "Sign in your wallet…" : "Claiming…") : `Accept the fee and claim ${usd(toCharity)} USDC`}
              </button>
            )}
          </div>
          {err && <p className="mt-3 text-sm text-destructive">{err}</p>}
          <p className="mt-3 text-xs text-muted-foreground">
            {gasless
              ? "You only sign: we send the transaction and pay the network fee. Your signature names these gifts and your wallet, so the money can only go to you."
              : "Plus a small Arbitrum network fee, paid in ETH by your wallet."}{" "}
            A gift nobody claims for a year can be taken back by its donor.
          </p>
        </>
      )}
    </div>
  );
};

export default UsdcClaimPanel;
