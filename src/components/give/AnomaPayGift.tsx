// "Pay from AnomaPay" for Give privately: a one-time AnomaPay address per gift, filled from the donor's own AnomaPay
// account, then spent into PrivateGifts through AnomaPay's forwarder. No wallet connects to this page. See anomaGift.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { type Chain, eth_getTransactionReceipt, getRpcClient, parseEventLogs, prepareEvent } from "thirdweb";
import { arbitrum } from "thirdweb/chains";
import type { AppResource } from "@anomaorg/anoma-app-sdk";
import type { Address } from "viem";
import { thirdwebClient } from "@/lib/c4c";
import { CHARITY_CLAIMS, PRIVATE_GIFTS } from "@/lib/addresses";
import { downloadReceipt, newSecret, receiptHash, type Hex, type PrivateGiftReceipt } from "@/lib/privateGift";
import { getArbitrum, giftAccount, loadSdk, quoteGift, readUsdc, submitGift, submitSendBack, TxFailed, waitForTx, type AnomaChain } from "@/lib/anomaGift";
import { smallCaps } from "@/components/site/SiteHeader";

const usd = (raw: bigint) => `$${(Number(raw) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
const STORE = "c4c-anomapay-gift";
const publicArbitrum: Chain = { ...arbitrum, rpc: "https://arb1.arbitrum.io/rpc" };
const giftEvent = prepareEvent({ signature: "event PrivateGift(uint256 indexed giftId, address indexed charity, uint256 amount, bytes32 receipt)" });

/** A gift in progress: what the browser keeps (and the donor's key file holds) until it is paid. `accountKey` opens
 *  the one-time AnomaPay account; it is left out of the paid receipt. */
export type PendingAnomaGift = PrivateGiftReceipt & { via: "anomapay"; accountKey: Hex; payAddress: string; requestId?: string; sentBack?: boolean };
const isKey = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);

const load = (): PendingAnomaGift | null => {
  try {
    const g = JSON.parse(localStorage.getItem(STORE) || "null");
    return g?.via === "anomapay" && isKey(g.secret) && isKey(g.accountKey) ? g : null;
  } catch {
    return null;
  }
};
const save = (g: PendingAnomaGift | null) => (g ? localStorage.setItem(STORE, JSON.stringify(g)) : localStorage.removeItem(STORE));

type Props = {
  charity: { wallet_address: string; organization_name: string } | null;
  label: string;
  onPaid: (r: PrivateGiftReceipt) => void;
};

const AnomaPayGift = ({ charity, label, onPaid }: Props) => {
  const [gift, setGift] = useState<PendingAnomaGift | null>(load);
  const [savedKey, setSavedKey] = useState(false);
  const [chain, setChain] = useState<AnomaChain | null>(null);
  const [balance, setBalance] = useState<{ resources: AppResource[]; total: bigint } | null>(null);
  const [quote, setQuote] = useState<{ amount: bigint; fee: bigint } | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [backTo, setBackTo] = useState("");
  const [showBack, setShowBack] = useState(false);
  const [copied, setCopied] = useState(false);
  const polling = useRef(false);
  const priced = useRef(-1n);
  const [resumeError, setResumeError] = useState("");

  // A key file from an earlier visit (or another browser): its account is derived again from its accountKey, never read
  // from the file.
  const resume = async (file: File | undefined) => {
    if (!file) return;
    setResumeError("");
    try {
      const f = JSON.parse(await file.text());
      if (f?.kind === "c4c-private-gift" && f?.txHash && !f?.accountKey) throw new Error("That's a paid receipt. To reach this gift's address again, open its key file.");
      if (f?.kind !== "c4c-private-gift" || f?.via !== "anomapay" || !isKey(f.secret) || !isKey(f.accountKey) || !/^0x[0-9a-fA-F]{40}$/.test(f.charity ?? "")) {
        throw new Error("That isn't a key file for an AnomaPay gift.");
      }
      await loadSdk();
      priced.current = -1n;
      // Rebuilt from the fields a key file holds; its address is derived again, never read from the file.
      update({
        kind: "c4c-private-gift", version: 1, chainId: 42161, privateGifts: PRIVATE_GIFTS, charityClaims: CHARITY_CLAIMS,
        charity: f.charity, charityName: String(f.charityName ?? "the charity").slice(0, 200), amount: "",
        label: typeof f.label === "string" ? f.label.slice(0, 120) : "", secret: f.secret, receipt: "0x" as Hex,
        createdAt: typeof f.createdAt === "string" ? f.createdAt : new Date().toISOString(),
        via: "anomapay", accountKey: f.accountKey, payAddress: giftAccount(f.accountKey).payAddress,
      });
      setSavedKey(true);
    } catch (e) {
      setResumeError(e instanceof Error && !(e instanceof SyntaxError) ? e.message : "That isn't a key file for an AnomaPay gift.");
    }
  };

  const btn = "inline-flex min-h-[48px] items-center justify-center gap-2 bg-ed-brand px-6 text-[16px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-50";
  const link = "text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]";

  const update = (g: PendingAnomaGift | null) => { save(g); setGift(g); };

  // Is AnomaPay open here? Asked once when the option is shown, before any address is made.
  const [offered, setOffered] = useState<"checking" | "yes" | "no">("checking");
  const [offerError, setOfferError] = useState("");
  useEffect(() => {
    let live = true;
    getArbitrum()
      .then((c) => { if (live) { setChain(c); setOffered("yes"); } })
      .catch((e) => { if (live) { setOffered("no"); setOfferError(e instanceof Error ? e.message : String(e)); } });
    return () => { live = false; };
  }, []);

  const start = async () => {
    if (!charity) return;
    setError("");
    setBusy(true);
    try {
      await loadSdk();
      const secret = newSecret();
      const accountKey = newSecret();
      const { payAddress } = giftAccount(accountKey);
      update({
        kind: "c4c-private-gift", version: 1, chainId: 42161, privateGifts: PRIVATE_GIFTS, charityClaims: CHARITY_CLAIMS,
        charity: charity.wallet_address, charityName: charity.organization_name, amount: "", label: label.trim(),
        secret, receipt: "0x" as Hex, createdAt: new Date().toISOString(), via: "anomapay", accountKey, payAddress,
      });
      setSavedKey(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // Reads the one-time account's balance, and prices the gift once there is one.
  const refresh = useCallback(async (g: PendingAnomaGift) => {
    await loadSdk();
    const c = chain ?? (await getArbitrum());
    setChain(c);
    const { keyring } = giftAccount(g.accountKey);
    const b = await readUsdc(keyring, c);
    setBalance(b);
    if (b.total === priced.current && b.total > 0n) return b;
    priced.current = b.total;
    if (b.total > 0n) {
      setQuote(await quoteGift(keyring, c, b.resources, b.total, g.charity as Address, (amt) => receiptHash(g.secret, g.charity, amt, g.label ?? "")));
    } else setQuote(null);
    return b;
  }, [chain]);

  // A gift already handed to AnomaPay before a reload: see how it ended.
  const finish = useCallback(async (g: PendingAnomaGift, requestId: string) => {
    setStatus("AnomaPay is proving and sending the gift…");
    let txHash: Hex;
    try {
      txHash = await waitForTx(requestId, (s) => setStatus(
        s === "proofGeneration" ? "AnomaPay is making the zero-knowledge proof…" : s === "broadcast" ? "Sending on Arbitrum…" : "AnomaPay is preparing the gift…",
      ));
    } catch (e) {
      if (e instanceof TxFailed) {
        // Nothing moved: the money is still at the gift's address. Back to the balance, to give or send it back.
        priced.current = -1n;
        update({ ...g, requestId: undefined, sentBack: undefined, amount: "", receipt: "0x" as Hex });
        throw new Error(`AnomaPay couldn't complete it (${e.message.slice(0, 120)}). The money is still at this gift's address: try again, or send it back.`);
      }
      throw e;
    }
    if (g.sentBack) {
      update(null);
      setStatus("Sent back to your AnomaPay account.");
      return;
    }
    const rc = await eth_getTransactionReceipt(getRpcClient({ client: thirdwebClient, chain: publicArbitrum }), { hash: txHash });
    const ev = parseEventLogs({ events: [giftEvent], logs: rc.logs.filter((l) => l.address.toLowerCase() === PRIVATE_GIFTS.toLowerCase()) })
      .find((l) => l.args.receipt.toLowerCase() === g.receipt.toLowerCase());
    if (!ev) throw new Error("The transaction went through but holds no gift with this receipt. Keep your key file and contact us.");
    const paid: PrivateGiftReceipt = { ...g, amount: ev.args.amount.toString(), txHash, giftId: ev.args.giftId.toString() };
    delete (paid as Partial<PendingAnomaGift>).payAddress;
    delete (paid as Partial<PendingAnomaGift>).requestId;
    delete (paid as Partial<PendingAnomaGift>).via;
    delete (paid as Partial<PendingAnomaGift>).accountKey;
    delete (paid as Partial<PendingAnomaGift>).sentBack;
    update(null);
    onPaid(paid);
  }, [onPaid]);

  useEffect(() => {
    if (!gift || busy || polling.current) return;
    if (gift.requestId) {
      polling.current = true;
      setBusy(true);
      finish(gift, gift.requestId).catch((e) => setError(e instanceof Error ? e.message : String(e))).finally(() => { polling.current = false; setBusy(false); });
      return;
    }
    let stop = false;
    const tick = async () => {
      if (stop || polling.current) return;
      polling.current = true;
      try {
        await refresh(gift);
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        polling.current = false;
      }
    };
    tick();
    const id = setInterval(tick, 15_000);
    return () => { stop = true; clearInterval(id); };
    // `busy` too: when a request that failed after a reload is cleared, polling starts again once it settles.
  }, [gift?.secret, gift?.requestId, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const give = async () => {
    if (!gift || !chain || !quote) return;
    const shownFee = quote.fee;
    setBusy(true);
    setError("");
    try {
      const b = await refresh(gift); // fresh notes: one spent since the last read is rejected
      if (b.total === 0n) throw new Error("Nothing has arrived at this gift's address yet.");
      const { keyring } = giftAccount(gift.accountKey);
      setStatus("Preparing the gift in this browser…");
      // The receipt is sealed for the final amount, the same one the calls give.
      const r = await submitGift(keyring, chain, b.resources, b.total, gift.charity as Address, (amt) => receiptHash(gift.secret, gift.charity, amt, gift.label ?? ""), shownFee);
      const g = { ...gift, amount: r.amount.toString(), receipt: receiptHash(gift.secret, gift.charity, r.amount, gift.label ?? ""), requestId: r.requestId };
      update(g);
      await finish(g, r.requestId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  };

  const sendBack = async () => {
    if (!gift || !chain) return;
    setBusy(true);
    setError("");
    try {
      const b = await refresh(gift);
      if (b.total === 0n) throw new Error("There's nothing at this gift's address to send back.");
      setStatus("Preparing the transfer in this browser…");
      // Capped at the fee the donor was shown for the gift (or 2%, at least $0.05, if none was shown).
      const r = await submitSendBack(giftAccount(gift.accountKey).keyring, chain, b.resources, b.total, backTo.trim(), quote?.fee ?? (b.total / 50n > 50_000n ? b.total / 50n : 50_000n));
      const g = { ...gift, requestId: r.requestId, sentBack: true };
      update(g);
      await finish(g, r.requestId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStatus("");
    }
  };

  const copy = async () => {
    if (!gift) return;
    await navigator.clipboard.writeText(gift.payAddress).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!gift) {
    return (
      <div className="mt-6">
        <p className="m-0 text-[15px] leading-[1.6] text-[#3A352F]">
          You send USDC from your AnomaPay account to a one-time address made for this gift. This page then gives it to the
          charity through AnomaPay. No wallet connects here.
        </p>
        {offered === "no" ? (
          <p className="m-0 mt-5 border-t border-ed-line pt-4 text-[15px] leading-[1.6] text-[#9B2C1F]" role="alert">{offerError}</p>
        ) : (
          <>
            <button type="button" className={`mt-5 w-full ${btn}`} disabled={!charity || busy || offered !== "yes"} onClick={start}>
              {(busy || offered === "checking") && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Get a one-time AnomaPay address
            </button>
            {!charity && <p className="m-0 mt-3 text-[14px] text-ed-muted">Choose a charity first.</p>}
          </>
        )}
        {error && <p className="m-0 mt-3 text-[15px] text-[#9B2C1F]" role="alert">{error}</p>}
        <label className="mt-5 block cursor-pointer text-[14px] text-ed-muted underline underline-offset-4">
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => resume(e.target.files?.[0])} />
          Resume a gift from its key file
        </label>
        {resumeError && <p className="m-0 mt-2 text-[14px] text-[#9B2C1F]" role="alert">{resumeError}</p>}
      </div>
    );
  }

  const arrived = balance?.total ?? 0n;
  return (
    <div className="mt-6 border border-ed-ink p-5">
      <p className={`m-0 ${smallCaps} text-ed-muted`}>Gift to {gift.charityName}</p>
      {!savedKey && !gift.requestId && arrived === 0n ? (
        <>
          <p className="m-0 mt-3 text-[15px] leading-[1.6]">
            First download this gift's key file. Until the gift goes through, it is the only way back to the money you send,
            and once it does it becomes your receipt.
          </p>
          <button type="button" className={`mt-4 ${btn}`} onClick={() => { downloadReceipt(gift); setSavedKey(true); }}>Download the key file</button>
        </>
      ) : (
        <>
          <p className="m-0 mt-3 text-[15px] leading-[1.6]">
            In AnomaPay, send USDC <strong>on Arbitrum</strong> to this address, in one transfer. Send what you want to give: AnomaPay's fee comes out of it.
          </p>
          <p className="m-0 mt-3 break-all border-y border-ed-line py-3 font-mono text-[12px] leading-[1.5]">{gift.payAddress}</p>
          <button type="button" className={`mt-3 ${link}`} onClick={copy}>{copied ? "Copied" : "Copy the address"}</button>
          <div className="mt-5 border-t border-ed-line">
            <div className="flex items-baseline justify-between gap-4 border-b border-ed-line py-3">
              <span className="text-[15px]">Arrived</span>
              <span className="font-editorial text-[22px]">{balance ? usd(arrived) : "Checking…"}</span>
            </div>
            {quote && (
              <>
                <div className="flex items-baseline justify-between gap-4 border-b border-ed-line py-3"><span className="text-[15px] text-ed-muted">AnomaPay's fee</span><span className="text-[15px] text-ed-muted">{usd(quote.fee)}</span></div>
                <div className="flex items-baseline justify-between gap-4 border-b border-ed-line py-3"><span className="text-[15px]">The gift</span><span className="font-editorial text-[22px]">{usd(quote.amount)}</span></div>
                <p className="m-0 mt-2 text-[14px] text-ed-muted">The charity receives 97.5% of the gift when it claims; 2.5% supports the platform.</p>
              </>
            )}
          </div>
          {balance && arrived === 0n && !gift.requestId && <p className="m-0 mt-3 text-[14px] text-ed-muted">Checking every 15 seconds. AnomaPay can take a minute or two to show a new transfer.</p>}
          <button type="button" className={`mt-5 w-full ${btn}`} disabled={!quote || busy} onClick={give}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{busy && status ? status : quote ? `Give ${usd(quote.amount)} privately` : "Waiting for your transfer"}
          </button>
          {arrived > 0n && !gift.requestId && (
            showBack ? (
              <div className="mt-5">
                <label className={`${smallCaps} text-ed-muted`} htmlFor="ap-back">Your AnomaPay address</label>
                <input id="ap-back" value={backTo} onChange={(e) => setBackTo(e.target.value)} className="mt-2 w-full border-b border-ed-ink bg-transparent py-2 font-mono text-[12px] outline-none" />
                <button type="button" className={`mt-3 ${link}`} disabled={busy || !backTo.trim()} onClick={sendBack}>Send it all back</button>
              </div>
            ) : (
              <button type="button" className={`mt-4 block ${link}`} onClick={() => setShowBack(true)}>Changed your mind? Send it back to your AnomaPay</button>
            )
          )}
          <button type="button" className={`mt-4 block ${link}`} onClick={() => downloadReceipt(gift)}>Download the key file again</button>
        </>
      )}
      {error && <p className="m-0 mt-3 text-[15px] text-[#9B2C1F]" role="alert">{error}</p>}
      {balance !== null && arrived === 0n && !gift.requestId && !busy && (
        <button type="button" className="mt-4 block text-[14px] text-ed-muted underline underline-offset-4" onClick={() => { update(null); setBalance(null); setQuote(null); priced.current = -1n; }}>
          Start over (only before you send anything)
        </button>
      )}
    </div>
  );
};

export default AnomaPayGift;
