import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useActiveAccount, useActiveWalletChain, useSwitchActiveWalletChain } from "thirdweb/react";
import { getContract, parseEventLogs, prepareContractCall, prepareEvent, readContract, sendAndConfirmTransaction } from "thirdweb";
import { allowance, approve } from "thirdweb/extensions/erc20";
import { toUnits } from "thirdweb/utils";
import { useToast } from "@/hooks/use-toast";
import { api, type PublicCharity } from "@/lib/api";
import { thirdwebClient, thirdwebConfigured, arbitrumChain, ARBITRUM_CHAIN_ID } from "@/lib/c4c";
import { USDC_ADDRESS, getTokenContract } from "@/lib/tokens";
import { explorer, splitUsdc } from "@/lib/contracts";
import { CHARITY_CLAIMS, PRIVATE_GIFTS } from "@/lib/addresses";
import { checkReceipt, downloadReceipt, newSecret, receiptHash, type CheckResult, type Hex, type PrivateGiftReceipt } from "@/lib/privateGift";
import SitePage from "@/components/site/SitePage";
import { smallCaps } from "@/components/site/SiteHeader";
import { Folio, wrap } from "@/components/site/editorial";
import WalletButton from "@/components/site/WalletButton";
import envelope from "@/assets/photos/envelope.webp";
import AnomaPayGift from "@/components/give/AnomaPayGift";

const PRESETS = [25, 50, 100, 250];
const usd = (raw: bigint) => `$${(Number(raw) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const giftEvent = prepareEvent({ signature: "event PrivateGift(uint256 indexed giftId, address indexed charity, uint256 amount, bytes32 receipt)" });
const giftsContract = () => getContract({ client: thirdwebClient, chain: arbitrumChain, address: PRIVATE_GIFTS });

type Step = "idle" | "approving" | "sending";

const GivePrivately = () => {
  const { toast } = useToast();
  const account = useActiveAccount();
  const chain = useActiveWalletChain();
  const switchChain = useSwitchActiveWalletChain();
  const onArbitrum = chain?.id === ARBITRUM_CHAIN_ID;

  const [charities, setCharities] = useState<PublicCharity[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "failed">("loading");
  const [query, setQuery] = useState("");
  const [charity, setCharity] = useState<PublicCharity | null>(null);
  const [amount, setAmount] = useState("50");
  const [label, setLabel] = useState("");
  const [sealed, setSealed] = useState<PrivateGiftReceipt | null>(null);
  const [savedSealed, setSavedSealed] = useState(false);
  const [paid, setPaid] = useState<PrivateGiftReceipt | null>(null);
  const [savedPaid, setSavedPaid] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  // An AnomaPay gift left in progress in this browser reopens on AnomaPay.
  const [method, setMethod] = useState<"wallet" | "anomapay">(() => (typeof localStorage !== "undefined" && localStorage.getItem("c4c-anomapay-gift") ? "anomapay" : "wallet"));

  const [params] = useSearchParams();
  useEffect(() => {
    api.charities(undefined, !!params.get("charity")).then((l) => {
      const list = Array.isArray(l) ? l : [];
      setCharities(list);
      setListState("ready");
      const pre = params.get("charity"); // from a charity's Give page
      if (pre) setCharity(list.find((c) => c.id === pre) ?? null);
    }).catch(() => setListState("failed"));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const listed = charities.filter((c) => !/\(internal test\)/i.test(c.organization_name) && c.organization_name.toLowerCase().includes(query.toLowerCase()));

  const raw = useMemo(() => { try { const v = toUnits(amount || "0", 6); return v > 0n ? v : 0n; } catch { return 0n; } }, [amount]);
  const { fee, toCharity } = splitUsdc(raw);

  // Any change to the gift unseals it: the receipt is bound to the charity, amount and note.
  useEffect(() => { setSealed(null); setSavedSealed(false); }, [charity?.id, raw, label]);

  const seal = () => {
    if (!charity || raw === 0n) return;
    const secret = newSecret();
    const r: PrivateGiftReceipt = {
      kind: "c4c-private-gift", version: 1, chainId: 42161, privateGifts: PRIVATE_GIFTS, charityClaims: CHARITY_CLAIMS,
      charity: charity.wallet_address, charityName: charity.organization_name, amount: raw.toString(), label: label.trim(),
      secret, receipt: receiptHash(secret, charity.wallet_address, raw, label.trim()), createdAt: new Date().toISOString(),
    };
    setSealed(r);
  };

  const pay = async () => {
    if (!sealed || !account) return;
    try {
      const usdc = getTokenContract(USDC_ADDRESS);
      const raw = BigInt(sealed.amount); // what the receipt was sealed for, always
      const bal = await readContract({ contract: usdc, method: "function balanceOf(address) view returns (uint256)", params: [account.address] });
      if (bal < raw) throw new Error(`This wallet holds ${usd(bal)} USDC on Arbitrum; the gift is ${usd(raw)}.`);
      if ((await allowance({ contract: usdc, owner: account.address, spender: PRIVATE_GIFTS })) < raw) {
        setStep("approving");
        await sendAndConfirmTransaction({ account, transaction: approve({ contract: usdc, spender: PRIVATE_GIFTS, amountWei: raw }) });
      }
      setStep("sending");
      const tx = prepareContractCall({
        contract: giftsContract(),
        method: "function give(address charity, uint256 amount, bytes32 receipt) returns (uint256 giftId)",
        params: [sealed.charity as Hex, raw, sealed.receipt],
      });
      const rc = await sendAndConfirmTransaction({ account, transaction: tx });
      const ev = parseEventLogs({ events: [giftEvent], logs: rc.logs }).find((l) => l.args.receipt.toLowerCase() === sealed.receipt.toLowerCase());
      const done: PrivateGiftReceipt = { ...sealed, txHash: rc.transactionHash, giftId: ev?.args.giftId.toString() };
      setPaid(done);
      downloadReceipt(done);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const rejected = /reject|denied|cancel/i.test(msg);
      toast({
        title: rejected ? "Canceled" : /Sanctioned/i.test(msg) ? "This gift can't be sent" : "The gift didn't go through",
        description: rejected ? "Nothing was sent." : /Sanctioned/i.test(msg) ? "A wallet involved is on a sanctions list." : msg.slice(0, 200),
        variant: "destructive",
      });
    } finally {
      setStep("idle");
    }
  };

  useEffect(() => {
    if (!paid || savedPaid) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [paid, savedPaid]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setChecking(true);
    setCheck(null);
    try {
      setCheck(await checkReceipt(await file.text()));
    } catch {
      setCheck({ ok: false, reason: "Couldn't reach Arbitrum just now. Try again in a minute." });
    } finally {
      setChecking(false);
    }
  };

  const row = "flex items-baseline justify-between gap-4 border-b border-ed-line py-3.5";
  const btn = "inline-flex min-h-[48px] items-center justify-center gap-2 bg-ed-brand px-6 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-50";
  const link = "text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]";
  const busy = step !== "idle";
  const cta = !thirdwebConfigured ? "Gifts are paused" : !account ? "Connect a wallet" : !onArbitrum ? "Switch to Arbitrum"
    : step === "approving" ? "Approve USDC in your wallet…" : step === "sending" ? "Confirm the gift in your wallet…" : `Give ${usd(raw)} privately`;

  return (
    <SitePage headerRight={account ? <WalletButton chain={arbitrumChain} /> : undefined}>
      <section className={`${wrap} grid gap-10 pb-12 pt-16 md:grid-cols-12 md:gap-8 md:pt-24`}>
        <div className="md:col-span-7">
          <Folio>Give privately</Folio>
          <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.96] tracking-[-0.02em] md:text-[96px]">A gift sealed like a letter.</h1>
          <p className="m-0 mt-6 max-w-[560px] text-[18px] leading-[1.65] text-[#3A352F]">
            The charity's record of your gift names Crypto 4 A Cause's private-gift contract as the giver, not you. You keep a
            sealed receipt, and you choose whether to show it to the charity, who can check it's yours.
          </p>
        </div>
        <figure className="m-0 md:col-span-5">
          <img src={envelope} alt="A sealed envelope on a wooden desk" className="aspect-[4/3] w-full object-cover" />
        </figure>
      </section>

      {paid ? (
        <section className={`${wrap} py-14`}>
          <Folio>Sent</Folio>
          <p className="m-0 mt-4 max-w-[860px] font-editorial text-[40px] leading-[1.15] md:text-[52px]">
            Your gift is waiting for {paid.charityName} to claim. They receive {usd(splitUsdc(BigInt(paid.amount)).toCharity)}, and {usd(splitUsdc(BigInt(paid.amount)).fee)} supports the platform.
          </p>
          <div className="mt-8 max-w-[860px] border-y border-ed-line py-5">
            <p className="m-0 text-[17px] text-[#3A352F]">
              Download your paid receipt and keep it somewhere safe: it is the only proof the gift is yours, and nobody can make another.
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <button type="button" className={btn} onClick={() => { downloadReceipt(paid); setSavedPaid(true); }}>{savedPaid ? "Downloaded" : "Download the paid receipt"}</button>
            </div>
          </div>
          <a href={explorer.arbTx(paid.txHash!)} target="_blank" rel="noopener noreferrer" className="mt-6 block max-w-[860px] break-all font-mono text-[13px] text-ed-ink">
            Transaction on Arbiscan: {paid.txHash}
          </a>
          <div className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
            <button type="button" className={link} onClick={() => { setPaid(null); setSealed(null); setCharity(null); setLabel(""); }}>Give again →</button>
            <Link to="/" className="text-[17px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">Home</Link>
          </div>
        </section>
      ) : (
        <section className={`${wrap} grid gap-14 py-12 md:grid-cols-3 md:gap-12`}>
          {/* 1. Charity */}
          <div>
            <Folio>1 · Charity</Folio>
            {charity ? (
              <div className="mt-4 border-t border-ed-line pt-4">
                <p className="m-0 font-editorial text-[32px] leading-[1.1]">{charity.organization_name}</p>
                <p className="m-0 mt-2 break-all font-mono text-[12px] text-ed-muted">{charity.wallet_address}</p>
                <button type="button" className={`mt-4 ${link}`} onClick={() => setCharity(null)}>Choose another</button>
              </div>
            ) : (
              <div className="mt-4">
                <label className={`${smallCaps} text-ed-muted`} htmlFor="pg-search">Find a charity</label>
                <input id="pg-search" value={query} onChange={(e) => setQuery(e.target.value)} className="mt-2 w-full border-b border-ed-ink bg-transparent py-2 text-[17px] outline-none" placeholder="Name" />
                <ul className="m-0 mt-2 max-h-[360px] list-none overflow-auto p-0">
                  {listed.map((c) => (
                    <li key={c.id} className="border-b border-ed-line">
                      <button type="button" onClick={() => setCharity(c)} className="w-full py-3 text-left text-[16px] hover:text-ed-brand">{c.organization_name}</button>
                    </li>
                  ))}
                  {!listed.length && <li className="py-3 text-[15px] text-ed-muted">{listState === "loading" ? "Loading…" : listState === "failed" ? "Couldn't load charities. Refresh to try again." : query ? "No charity by that name." : "No charities are listed yet."}</li>}
                </ul>
              </div>
            )}
          </div>

          {/* 2. Gift and receipt */}
          <div>
            <Folio>2 · Gift</Folio>
            {method === "anomapay" && (
              <p className="m-0 mt-4 text-[15px] leading-[1.6] text-[#3A352F]">
                From AnomaPay, the gift is what you send to its one-time address, less AnomaPay's fee. Your receipt is sealed
                for that amount when the gift goes through.
              </p>
            )}
            <div className={method === "anomapay" ? "hidden" : ""}>
            <div className="mt-4 flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button key={p} type="button" onClick={() => setAmount(String(p))} aria-pressed={amount === String(p)}
                  className={`min-h-[44px] border px-4 text-[16px] ${amount === String(p) ? "border-ed-ink bg-ed-ink text-ed-bg" : "border-ed-line"}`}>${p}</button>
              ))}
            </div>
            <label className={`mt-5 block ${smallCaps} text-ed-muted`} htmlFor="pg-amount">Amount in USDC</label>
            <input id="pg-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="mt-2 w-full border-b border-ed-ink bg-transparent py-2 font-editorial text-[32px] outline-none" />
            </div>
            <label className={`mt-5 block ${smallCaps} text-ed-muted`} htmlFor="pg-note">A note for your receipt (optional)</label>
            <input id="pg-note" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} className="mt-2 w-full border-b border-ed-ink bg-transparent py-2 text-[17px] outline-none" placeholder="In memory of…" />
            <p className="m-0 mt-2 text-[14px] text-ed-muted">The note stays in your receipt file. It never goes on chain.</p>
            <div className={method === "anomapay" ? "hidden" : ""}>
            <div className="mt-6 border-t border-ed-line">
              <div className={row}><span className="text-[15px]">To {charity?.organization_name ?? "the charity"}</span><span className="font-editorial text-[22px]">{usd(toCharity)}</span></div>
              <div className={row}><span className="text-[15px] text-ed-muted">Platform fee (2.5%)</span><span className="text-[15px] text-ed-muted">{usd(fee)}</span></div>
            </div>
            {!sealed ? (
              <button type="button" className={`mt-6 w-full ${btn}`} disabled={!charity || raw === 0n} onClick={seal}>Seal the receipt</button>
            ) : (
              <div className="mt-6 border border-ed-ink p-5">
                <p className="m-0 text-[15px] leading-[1.6]">
                  Sealed with a secret made in this browser. Download the receipt now: the secret isn't stored anywhere else.
                </p>
                <p className="m-0 mt-3 break-all font-mono text-[12px] text-ed-muted">Receipt {sealed.receipt}</p>
                <button type="button" className={`mt-4 ${btn}`} onClick={() => { downloadReceipt(sealed); setSavedSealed(true); }}>
                  {savedSealed ? "Downloaded" : "Download the receipt"}
                </button>
              </div>
            )}
            </div>
          </div>

          {/* 3. Pay */}
          <div>
            <Folio>3 · Pay</Folio>
            <div className="mt-4 flex gap-2" role="radiogroup" aria-label="Pay from">
              {([["wallet", "From a wallet"], ["anomapay", "From AnomaPay"]] as const).map(([m, t]) => (
                <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                  className={`min-h-[44px] flex-1 border px-3 text-[15px] ${method === m ? "border-ed-ink bg-ed-ink text-ed-bg" : "border-ed-line"}`}>{t}</button>
              ))}
            </div>
            {method === "anomapay" ? (
              <>
                <ul className="m-0 mt-4 list-none border-t border-ed-line p-0 text-[15px] leading-[1.6] text-[#3A352F]">
                  <li className="border-b border-ed-line py-3.5">On chain, the gift comes from AnomaPay's shared forwarder, used by everyone who pays from AnomaPay: no wallet of yours appears.</li>
                  <li className="border-b border-ed-line py-3.5">AnomaPay's proving service sees the transfer it proves (amount, charity, receipt seal), as it does for every AnomaPay payment. It can't change it.</li>
                  <li className="border-b border-ed-line py-3.5">A private gift can't be taken back once given. Until then, you can send the money back to your AnomaPay account.</li>
                </ul>
                <AnomaPayGift
                  charity={charity}
                  label={label}
                  onPaid={(r) => { setPaid(r); downloadReceipt(r); }}
                />
              </>
            ) : (<>
            <ul className="m-0 mt-4 list-none border-t border-ed-line p-0 text-[15px] leading-[1.6] text-[#3A352F]">
              <li className="border-b border-ed-line py-3.5">The gift waits in the same escrow as every Crypto 4 A Cause gift, and the charity claims it as usual.</li>
              <li className="border-b border-ed-line py-3.5">The charity's escrow records the private-gift contract as the giver, so its gift list doesn't show you.</li>
              <li className="border-b border-ed-line py-3.5">The payment itself is public: Arbiscan shows which wallet sent it, to which charity and how much. Pay from a fresh wallet with no link to your name.</li>
              <li className="border-b border-ed-line py-3.5">A private gift can't be taken back. If the charity never claims it within a year and a month, it goes to the Crypto 4 A Cause fallback charity.</li>
            </ul>
            <div className="mt-6">{!account && <WalletButton chain={arbitrumChain} />}</div>
            {account && (
              <button type="button" className={`mt-2 w-full ${btn}`} disabled={!thirdwebConfigured || !sealed || !savedSealed || busy}
                onClick={!onArbitrum ? () => switchChain(arbitrumChain) : pay}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{cta}
              </button>
            )}
            {account && !savedSealed && <p className="m-0 mt-3 text-[14px] text-ed-muted">Seal and download your receipt first.</p>}
            </>)}
          </div>
        </section>
      )}

      {/* For charities */}
      <section id="check" className={`${wrap} border-t border-ed-line py-16`}>
        <div className="grid gap-10 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-5">
            <Folio>For charities</Folio>
            <h2 className="m-0 mt-4 font-editorial text-[40px] leading-[1.05] md:text-[56px]">Check a receipt.</h2>
            <p className="m-0 mt-4 max-w-[460px] text-[17px] leading-[1.65] text-[#3A352F]">
              A donor can show you their receipt file to prove a private gift was theirs, for an acknowledgment or a thank-you.
              The check runs in this browser against the chain. Nothing is uploaded.
            </p>
          </div>
          <div className="md:col-span-7">
            <label className="flex min-h-[120px] cursor-pointer items-center justify-center border border-dashed border-ed-ink px-6 text-center text-[16px]">
              <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
              {checking ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking on Arbitrum…</span> : "Choose a receipt file"}
            </label>
            {check && (check.ok ? (
              <div className="mt-6 border-t border-ed-line" role="status">
                <p className="m-0 py-4 font-editorial text-[28px]">This receipt is genuine.</p>
                <div className={row}><span>Gift</span><span className="font-mono text-[14px]">#{check.giftId.toString()}</span></div>
                <div className={row}><span>To</span><span className="break-all font-mono text-[13px]">{check.charity}</span></div>
                <div className={row}><span>Amount</span><span>{usd(check.amount)}</span></div>
                <div className={row}><span>Given</span><span>{check.createdAt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</span></div>
                <div className={row}><span>Status</span><span>{check.state === "waiting" ? "Waiting to be claimed" : check.state === "claimed" ? "Claimed" : "Moved on unclaimed"}</span></div>
              </div>
            ) : (
              <p className="m-0 mt-6 text-[16px] text-[#9B2C1F]" role="alert">{"reason" in check ? check.reason : ""}</p>
            ))}
          </div>
        </div>
      </section>
    </SitePage>
  );
};

export default GivePrivately;
