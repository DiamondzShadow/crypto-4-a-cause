import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, Loader2, Search } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { api, type PublicCharity } from "@/lib/api";
import { BuyWidget, useActiveAccount, useActiveWallet, useActiveWalletChain, useSwitchActiveWalletChain } from "thirdweb/react";
import { prepareContractCall, readContract, sendAndConfirmTransaction } from "thirdweb";
import { allowance, approve, transfer } from "thirdweb/extensions/erc20";
import { toTokens, toUnits } from "thirdweb/utils";
import { thirdwebClient, thirdwebConfigured, arbitrumChain, ARBITRUM_CHAIN_ID, SPONSOR_GAS_ARBITRUM } from "@/lib/c4c";
import { DONATION_ASSETS, USDC_ADDRESS, getTokenContract, type DonationAsset } from "@/lib/tokens";
import { CHARITY_CLAIMS, claimsContract, explorer, splitUsdc } from "@/lib/contracts";
import SitePage from "@/components/site/SitePage";
import { smallCaps } from "@/components/site/SiteHeader";
import { Folio, wrap } from "@/components/site/editorial";
import volunteers from "@/assets/photos/volunteers.webp";
import envelope from "@/assets/photos/envelope.webp";
import WalletButton from "@/components/site/WalletButton";
import DonateBtc from "@/components/donate/DonateBtc";
import GiveWithFaceId from "@/components/donate/GiveWithFaceId";
import { signUsdcPermit } from "@/lib/permit";
import VerifiedBy from "@/components/VerifiedBy";
import { savedBtcOrders, type SavedBtcOrder } from "@/lib/btcOrders";

const CATEGORY_LABELS: Record<string, string> = {
  education: "Education",
  health: "Health",
  environment: "Environment",
  humanitarian: "Humanitarian",
  animals: "Animals",
  arts_culture: "Arts & Culture",
  community: "Community",
  religious: "Religious",
  other: "Other",
};

const PRESETS: Record<string, number[]> = { USDC: [25, 50, 100, 250], C4C: [10_000, 50_000, 100_000, 500_000] };

const externalUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
const randomRef = () => `0x${Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("")}` as `0x${string}`;

function fmt(asset: DonationAsset, raw: bigint) {
  const n = Number(raw) / 10 ** asset.decimals;
  return asset.symbol === "USDC"
    ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} C4C`;
}

const Donate = () => {
  const [charities, setCharities] = useState<PublicCharity[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [charity, setCharity] = useState<PublicCharity | null>(null);
  const [asset, setAsset] = useState<DonationAsset>(DONATION_ASSETS[1] ?? DONATION_ASSETS[0]);
  const [amount, setAmount] = useState("100");
  const [step, setStep] = useState<"idle" | "signing" | "approving" | "sending">("idle");
  const [usdcBal, setUsdcBal] = useState<bigint | null>(null);
  const [buying, setBuying] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [btcMode, setBtcMode] = useState(false);
  const [params, setParams] = useSearchParams();
  const btcId = params.get("btc") ?? undefined;
  const [openBtc, setOpenBtc] = useState<SavedBtcOrder[]>([]);

  const { user } = useAuth();
  const { toast } = useToast();
  const account = useActiveAccount();
  const activeWallet = useActiveWallet();
  const chain = useActiveWalletChain();
  const switchChain = useSwitchActiveWalletChain();
  const onArbitrum = chain?.id === ARBITRUM_CHAIN_ID;
  // The site's own wallet pays no gas when sponsorship is on (EIP-7702); other wallets pay their own.
  const gasFree = SPONSOR_GAS_ARBITRUM && activeWallet?.id === "inApp";

  // The donor's USDC on Arbitrum, so the page can offer a card top-up before the gift instead of failing at it.
  const refreshUsdc = () => {
    if (!account) { setUsdcBal(null); return; }
    readContract({ contract: getTokenContract(USDC_ADDRESS), method: "function balanceOf(address) view returns (uint256)", params: [account.address] })
      .then(setUsdcBal).catch(() => setUsdcBal(null));
  };
  useEffect(refreshUsdc, [account?.address]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // A link that names a charity (or a Bitcoin donation) may point at one of our test listings, which lists leave out.
    api.charities(undefined, !!params.get("charity") || !!params.get("btc"))
      .then((list) => setCharities(Array.isArray(list) ? list : []))
      .catch(() => toast({ title: "Couldn't load charities", description: "Please refresh to try again.", variant: "destructive" }))
      .finally(() => setLoading(false));
  }, [toast]);

  // A Bitcoin donation link (/donate?btc=<id>) reopens that donation on its charity's page.
  useEffect(() => {
    if (!btcId || loading) return;
    api.btcOrder(btcId).then((o) => {
      const c = charities.find((x) => x.id === o.charity_application_id)
        ?? { id: o.charity_application_id, organization_name: o.charity_name ?? "the charity", category: "other", mission_statement: "", wallet_address: "", website: null } as PublicCharity;
      setCharity(c);
      setBtcMode(true);
    }).catch(() => toast({ title: "Couldn't find that Bitcoin donation", description: "Check the link, or find it by your refund address.", variant: "destructive" }));
  }, [btcId, loading, charities, toast]);
  // Bitcoin donations this browser started that haven't finished yet.
  useEffect(() => {
    const saved = savedBtcOrders().slice(0, 5);
    Promise.all(saved.map((s) => api.btcOrder(s.id).then((o) => {
      // An unpaid order whose 10-minute window has passed can't take payment any more, so it isn't "open".
      // (A relay order's address has no deadline.)
      const lapsed = o.status === "awaiting_payment" && o.btc_received_sats == null && !!o.pay_by && new Date(o.pay_by).getTime() < Date.now();
      return ["awaiting_payment", "in_progress", "delivered"].includes(o.status) && !lapsed ? s : null;
    }).catch(() => null)))
      .then((rows) => setOpenBtc(rows.filter((r): r is SavedBtcOrder => !!r)));
  }, [btcId]);
  const openBtcOrder = (id: string) => setParams({ btc: id });
  // A charity link (/donate?charity=<id>), e.g. from the homepage index, opens that charity directly.
  const charityParam = params.get("charity");
  useEffect(() => {
    if (!charityParam || loading || charity) return;
    const c = charities.find((x) => x.id === charityParam);
    if (c) setCharity(c);
  }, [charityParam, loading, charities, charity]);

  // A test listing is loaded only so its own link works; the picker never offers it.
  const filtered = charities.filter((c) => {
    const q = query.toLowerCase();
    return !/\(internal test\)/i.test(c.organization_name) && (!category || c.category === category) && (c.organization_name.toLowerCase().includes(q) || c.mission_statement.toLowerCase().includes(q));
  });

  const isUsdc = asset.symbol === "USDC";
  const raw = useMemo(() => {
    try {
      const v = toUnits(amount || "0", asset.decimals);
      return v > 0n ? v : 0n;
    } catch {
      return 0n;
    }
  }, [amount, asset]);
  const { fee, toCharity } = isUsdc ? splitUsdc(raw) : { fee: 0n, toCharity: raw };
  const busy = step !== "idle";

  const pickAsset = (a: DonationAsset) => {
    setBtcMode(false);
    if (btcId) setParams({});
    setAsset(a);
    setAmount(String(a.symbol === "USDC" ? 100 : 100_000));
  };

  const donate = async () => {
    if (!charity || !account || raw === 0n) return;
    try {
      let hash: string;
      if (isUsdc) {
        // USDC waits in CharityClaims (Arbitrum One) under the charity's wallet until the charity claims it,
        // accepting the platform fee.
        if (!CHARITY_CLAIMS) throw new Error("USDC donations are opening soon.");
        const usdc = getTokenContract(asset.address);
        const spender = CHARITY_CLAIMS;
        const to = charity.wallet_address as `0x${string}`;
        let tx: Parameters<typeof sendAndConfirmTransaction>[0]["transaction"] = prepareContractCall({
          contract: claimsContract(),
          method: "function donate(address charity, uint256 amount, bytes32 ref) returns (uint256 id)",
          params: [to, raw, randomRef()],
        });
        if ((await allowance({ contract: usdc, owner: account.address, spender })) < raw) {
          // One signature: a USDC permit, sent with the gift in a single transaction (donateWithPermit). A wallet
          // that can't sign a plain permit (some smart wallets) falls back to an approval and then the gift.
          setStep("signing");
          let permit: Awaited<ReturnType<typeof signUsdcPermit>> | null = null;
          try {
            permit = await signUsdcPermit(account, spender, raw);
          } catch (e) {
            if (/reject|denied|cancel/i.test(e instanceof Error ? e.message : String(e))) throw e;
          }
          if (permit) {
            tx = prepareContractCall({
              contract: claimsContract(),
              method: "function donateWithPermit(address charity, uint256 amount, bytes32 ref, uint256 deadline, uint8 v, bytes32 r, bytes32 s) returns (uint256)",
              params: [to, raw, randomRef(), permit.deadline, permit.v, permit.r, permit.s],
            });
          } else {
            setStep("approving");
            await sendAndConfirmTransaction({ account, transaction: approve({ contract: usdc, spender, amountWei: raw }) });
          }
        }
        setStep("sending");
        hash = (await sendAndConfirmTransaction({ account, transaction: tx })).transactionHash;
      } else {
        // C4C goes straight to the charity, with no platform fee.
        setStep("sending");
        const tx = transfer({ contract: getTokenContract(asset.address), to: charity.wallet_address, amountWei: raw });
        hash = (await sendAndConfirmTransaction({ account, transaction: tx })).transactionHash;
      }
      setTxHash(hash);
      refreshUsdc();
      if (user) {
        // The server confirms the transfer on-chain before it counts.
        await api.recordDonation({
          charity_application_id: charity.id,
          from_address: account.address,
          token_address: asset.address,
          amount_raw: raw.toString(),
          tx_hash: hash,
        }).catch((e) => console.error("Failed to record donation:", e));
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      const rejected = /reject|denied|cancel/i.test(msg);
      const sanctioned = /Sanctioned/i.test(msg);
      toast({
        title: rejected ? "Transaction canceled" : sanctioned ? "This donation can't be sent" : "Donation failed",
        description: rejected ? "Nothing was sent." : sanctioned ? "One of the wallets is on a sanctions list." : msg.slice(0, 200),
        variant: "destructive",
      });
    } finally {
      setStep("idle");
    }
  };

  const reset = () => {
    setBtcMode(false);
    if (btcId || charityParam) setParams({});
    setCharity(null);
    setTxHash(null);
    setAmount(String(isUsdc ? 100 : 100_000));
  };

  const wallet = <WalletButton chain={arbitrumChain} />;

  // ------------------------------------------------------------------ directory
  if (!charity) {
    return (
      <SitePage>
        <section className={`${wrap} grid gap-10 pb-10 pt-16 md:grid-cols-12 md:gap-8 md:pt-24`}>
          <div className="md:col-span-7">
            <Folio>Give</Folio>
            <h1 className="m-0 mt-4 font-editorial text-[56px] leading-[0.96] tracking-[-0.02em] md:text-[96px]">Choose a charity.</h1>
            <p className="m-0 mt-6 max-w-[520px] text-[18px] leading-[1.65] text-[#3A352F]">
              Every charity listed proved its payout wallet, passed business verification and was approved by our review.
              US charities are also listed by the IRS as tax-exempt.
            </p>
          </div>
          <figure className="m-0 hidden md:col-span-4 md:col-start-9 md:block">
            <img src={envelope} alt="A woman sealing an envelope at her kitchen table" className="aspect-[4/5] w-full object-cover" />
            <figcaption className="mt-3 font-editorial text-[16px] italic text-ed-muted">Sealing a gift before school drop-off.</figcaption>
          </figure>
        </section>
        <section className={`${wrap} pb-24`}>
          {openBtc.length > 0 && (
            <div className="mb-10 border-y border-ed-ink py-5">
              <p className={`m-0 ${smallCaps} text-ed-muted`}>Your Bitcoin donation is still open</p>
              {openBtc.map((o) => (
                <button key={o.id} type="button" onClick={() => openBtcOrder(o.id)} className="mt-2 block text-left font-editorial text-[22px] text-ed-brand underline decoration-1 underline-offset-[5px]">
                  {o.btc} BTC to {o.charity_name}, started {new Date(o.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}: continue →
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-5 border-t border-ed-ink pt-6 md:flex-row md:items-end md:justify-between">
            <label className="relative block w-full max-w-[460px]">
              <span className="sr-only">Search charities</span>
              <Search className="absolute left-0 top-1/2 h-5 w-5 -translate-y-1/2 text-ed-muted" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or mission"
                className="h-12 w-full border-0 border-b border-ed-line bg-transparent pl-8 font-editorial text-[22px] outline-none placeholder:text-ed-muted focus:border-ed-ink"
              />
            </label>
            <div className="flex flex-wrap gap-x-6 gap-y-2" role="group" aria-label="Category">
              {[null, ...Object.keys(CATEGORY_LABELS)].map((c) => (
                <button
                  key={c ?? "all"}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={`${smallCaps} ${category === c ? "text-ed-ink underline decoration-1 underline-offset-[6px]" : "text-ed-muted hover:text-ed-ink"}`}
                >
                  {c ? CATEGORY_LABELS[c] : "All"}
                </button>
              ))}
            </div>
          </div>
          {loading ? (
            <p className="m-0 py-16 font-editorial text-[24px] italic text-ed-muted">Loading the charities…</p>
          ) : filtered.length === 0 ? (
            <div className="border-b border-ed-line py-16">
              <h2 className="m-0 font-editorial text-[36px]">{charities.length === 0 ? "The first charities are in review." : "No charity matches."}</h2>
              <p className="m-0 mt-3 max-w-md text-[16px] text-ed-muted">
                {charities.length === 0 ? "Approved charities appear here as soon as they pass review." : "Try a different search or category."}
              </p>
              {charities.length === 0 && <Link to="/apply" className="mt-6 inline-block text-[17px] font-medium text-ed-brand underline underline-offset-[5px]">List your charity →</Link>}
            </div>
          ) : (
            <ol className="m-0 mt-2 list-none p-0">
              {filtered.map((c, i) => (
                <li key={c.id} className="grid gap-x-8 gap-y-3 border-b border-ed-line py-8 md:grid-cols-[60px_minmax(0,4fr)_minmax(0,5fr)_auto] md:items-baseline">
                  <span className="font-editorial text-[22px] italic text-ed-brand">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <p className={`m-0 ${smallCaps} text-ed-muted`}>{CATEGORY_LABELS[c.category] ?? c.category}</p>
                    <h2 className="m-0 mt-1 font-editorial text-[36px] leading-[1.04]">{c.organization_name}</h2>
                    {c.website && (
                      <a href={externalUrl(c.website)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-[14px] text-ed-muted underline underline-offset-4">
                        Website <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <div>
                    <p className="m-0 line-clamp-3 max-w-[520px] text-[16px] leading-[1.65] text-[#3A352F]">{c.mission_statement}</p>
                    <VerifiedBy charity={c} />
                  </div>
                  <button type="button" onClick={() => setCharity(c)} className="justify-self-start text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">
                    Give →
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </SitePage>
    );
  }

  // ------------------------------------------------------------------ banner (design B): the charity's name set into a photograph
  const banner = (
    <section className="relative isolate min-h-[520px] overflow-hidden bg-ed-ink md:min-h-[640px]">
      <img src={volunteers} alt="Two volunteers sorting donated sweaters at a long table" className="absolute inset-0 -z-10 h-full w-full object-cover" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(13,10,8,0.5)_0%,rgba(13,10,8,0)_30%,rgba(13,10,8,0)_55%,rgba(13,10,8,0.62)_100%)]" />
      <div className={`${wrap} flex min-h-[420px] flex-col justify-end pb-10 md:min-h-[540px] md:pb-12`}>
        <button type="button" onClick={reset} className={`mb-4 inline-flex items-center gap-1.5 self-start ${smallCaps} text-white/90`}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> All charities
        </button>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <h1 className="m-0 max-w-[1000px] font-editorial text-[52px] leading-[0.95] tracking-[-0.02em] text-white md:text-[104px]">{charity.organization_name}</h1>
          <p className="m-0 font-editorial text-[16px] italic text-[#EDE7DC]">Sorting winter coats on a Tuesday night.</p>
        </div>
      </div>
    </section>
  );

  // ------------------------------------------------------------------ thank you
  if (txHash) {
    return (
      <SitePage overPhoto headerRight={account ? wallet : undefined}>
        {banner}
        <section className={`${wrap} py-20`}>
          <Folio>Thank you</Folio>
          <p className="m-0 mt-4 max-w-[820px] font-editorial text-[40px] leading-[1.15] md:text-[52px]">
            {isUsdc
              ? `Your gift is waiting for ${charity.organization_name} to claim. They receive ${fmt(asset, toCharity)}, and ${fmt(asset, fee)} supports the platform.`
              : `${fmt(asset, toCharity)} is on its way to ${charity.organization_name}.`}
          </p>
          <a href={explorer.arbTx(txHash)} target="_blank" rel="noopener noreferrer" className="mt-8 block max-w-[820px] break-all border-y border-ed-line py-4 font-mono text-[13px] text-ed-ink no-underline">
            Transaction on Arbiscan: {txHash}
          </a>
          <p className="m-0 mt-6 text-[16px] text-ed-muted">
            {user ? "It appears in your donation history once confirmed, usually within a minute." : <><Link to="/donor-onboarding">Create an account</Link> to keep a record of future gifts.</>}
          </p>
          <div className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
            <button type="button" onClick={reset} className="text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Give again →</button>
            <Link to="/" className="text-[17px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">Home</Link>
          </div>
        </section>
      </SitePage>
    );
  }

  // ------------------------------------------------------------------ donate (design B: three columns under the banner)
  const short = isUsdc && !!account && usdcBal !== null && usdcBal < raw;
  const cta = !thirdwebConfigured
    ? "Donations are paused"
    : !account
      ? "Connect a wallet to give"
      : !onArbitrum
        ? "Switch to Arbitrum"
        : step === "signing"
          ? activeWallet?.id === "inApp" ? "Confirm with Face ID…" : "Sign the gift in your wallet…"
        : short && !busy
          ? "Add USDC to give"
        : step === "approving"
          ? "Approve USDC in your wallet…"
          : step === "sending"
            ? "Confirm in your wallet…"
            : `Give ${fmt(asset, raw)}`;
  const onCta = !account || !thirdwebConfigured ? undefined : !onArbitrum ? () => switchChain(arbitrumChain) : donate;
  const checks = ["Wallet proven by signature", "Business verified by Sumsub", "US charities: listed by the IRS", "Approved by review"];
  const choices: { key: string; label: string; fee: string; on: boolean; pick: () => void }[] = [
    ...DONATION_ASSETS.map((a) => ({ key: a.symbol, label: a.symbol, fee: a.symbol === "USDC" ? "2.5% fee" : "No fee", on: !btcMode && a.symbol === asset.symbol, pick: () => pickAsset(a) })),
    { key: "BTC", label: "Bitcoin", fee: "2.5% fee", on: btcMode, pick: () => setBtcMode(true) },
  ].sort((x, y) => ["USDC", "BTC", "C4C"].indexOf(x.key) - ["USDC", "BTC", "C4C"].indexOf(y.key));
  const row = "flex items-baseline justify-between gap-4 border-b border-ed-line py-3.5";

  return (
    <SitePage overPhoto headerRight={account ? wallet : undefined}>
      {banner}
      <section className={`${wrap} grid gap-14 py-14 md:grid-cols-3 md:gap-12 md:py-20`}>
        {/* About */}
        <div>
          <Folio>About</Folio>
          <p className="m-0 mt-4 font-editorial text-[30px] leading-[1.2]">{charity.mission_statement}</p>
          {charity.verified_by ? <div className="mt-8 border-t border-ed-line pt-2"><VerifiedBy charity={charity} /></div> : (
            <ul className="m-0 mt-10 list-none border-t border-ed-line p-0">
              {checks.map((c) => <li key={c} className="border-b border-ed-line py-3.5 text-[15px] text-[#3A352F]">{c}</li>)}
            </ul>
          )}
          {charity.website && (
            <a href={externalUrl(charity.website)} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-1 text-[15px] text-ed-ink underline underline-offset-4">
              {charity.website.replace(/^https?:\/\//, "")} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {/* Give in + amount (in Bitcoin mode, the Bitcoin flow follows here across two columns) */}
        <div className={btcMode ? "md:col-span-2" : ""}>
          <Folio>Give in</Folio>
          <div role="radiogroup" aria-label="Give in" className="mt-3 border-t border-ed-line">
            {choices.map((c) => (
              <button key={c.key} type="button" role="radio" aria-checked={c.on} onClick={c.pick} className="flex w-full items-center gap-4 border-b border-ed-line py-4 text-left">
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${c.on ? "border-ed-brand bg-ed-brand" : "border-ed-ink"}`} aria-hidden="true">
                  {c.on && <span className="h-1.5 w-1.5 rounded-full bg-ed-bg" />}
                </span>
                <span className={`flex-1 font-editorial text-[26px] leading-none ${c.on ? "text-ed-ink" : "text-[#3A352F]"}`}>{c.label}</span>
                <span className={`font-editorial text-[17px] italic ${c.on ? "text-ed-brand" : "text-ed-muted"}`}>{c.fee}</span>
              </button>
            ))}
          </div>
          {btcMode && (
            <div className="mt-10">
              <DonateBtc key={btcId ?? "new"} charity={charity} resumeId={btcId} onOpen={openBtcOrder} />
            </div>
          )}
          {!btcMode && (
            <fieldset className="m-0 mt-10 border-0 p-0">
              <legend className="mb-3"><Folio>Amount</Folio></legend>
              <div className="flex flex-wrap gap-x-7 gap-y-2">
                {PRESETS[asset.symbol].map((p) => {
                  const on = amount === String(p);
                  return (
                    <button key={p} type="button" aria-pressed={on} onClick={() => setAmount(String(p))}
                      className={`font-editorial text-[36px] leading-tight ${on ? "text-ed-ink underline decoration-ed-brand decoration-2 underline-offset-[10px]" : "text-ed-muted hover:text-ed-ink"}`}>
                      {isUsdc ? `$${p}` : `${p / 1000}K`}
                    </button>
                  );
                })}
              </div>
              <label className="mt-6 flex flex-col gap-1">
                <span className="text-[14px] text-ed-muted">Or enter an amount in {asset.symbol}</span>
                <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)}
                  className="h-12 border-0 border-b border-ed-ink bg-transparent font-editorial text-[28px] outline-none focus:border-ed-brand" />
              </label>
            </fieldset>
          )}
        </div>

        {/* Your gift */}
        {!btcMode && (
        <div>
            <>
              <Folio>Your gift</Folio>
              <p className="m-0 mt-2 font-editorial text-[64px] leading-none tracking-[-0.02em] md:text-[88px]">{fmt(asset, raw)}</p>
              <div className="mt-8 border-t border-ed-ink">
                <div className={row}><span className="text-[15px] text-[#3A352F]">{isUsdc ? "They receive, when they claim" : "They receive"}</span><span className="font-editorial text-[22px]">{fmt(asset, toCharity)}</span></div>
                <div className={row}><span className="text-[15px] text-[#3A352F]">Platform fee</span><span className="font-editorial text-[22px]">{isUsdc ? fmt(asset, fee) : "None"}</span></div>
                {isUsdc && <div className={row}><span className="text-[15px] text-[#3A352F]">Network fee to claim</span><span className="font-editorial text-[22px]">Paid by us</span></div>}
              </div>
              <div className="mt-8">
                {short && onArbitrum && !busy && (
                  <div className="mb-6 border border-ed-line bg-white/60 p-5">
                    <p className="m-0 font-editorial text-[22px] leading-[1.2]">You have {fmt(asset, usdcBal ?? 0n)} in USDC.</p>
                    <p className="m-0 mt-2 text-[14px] leading-[1.6] text-[#3A352F]">
                      Add {fmt(asset, raw - (usdcBal ?? 0n))} by card or Apple Pay. It goes straight to your own wallet as USDC on Arbitrum; then you give it here.
                    </p>
                    {!buying ? (
                      <button type="button" onClick={() => setBuying(true)} className="mt-4 text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">
                        Pay by card or Apple Pay →
                      </button>
                    ) : (
                      <div className="mt-4">
                        <BuyWidget
                          client={thirdwebClient}
                          chain={arbitrumChain}
                          tokenAddress={USDC_ADDRESS as `0x${string}`}
                          amount={(Math.ceil(Number(toTokens(raw - (usdcBal ?? 0n), 6)) * 100) / 100).toFixed(2)}
                          receiverAddress={account!.address as `0x${string}`}
                          theme="light"
                          title="Add USDC"
                          description="Delivered to your wallet on Arbitrum."
                          onSuccess={() => { setBuying(false); refreshUsdc(); }}
                        />
                        <p className="m-0 mt-3 text-[12px] leading-[1.6] text-ed-muted">
                          The card payment is handled by thirdweb's payment partners, who may ask to verify you. Their fee is shown before you pay. Crypto 4 A Cause never holds the money.
                        </p>
                      </div>
                    )}
                  </div>
                )}
                {!account && thirdwebConfigured ? (
                  <GiveWithFaceId fallback={wallet} />
                ) : (
                  <button type="button" onClick={onCta} disabled={busy || raw === 0n || !thirdwebConfigured || (short && onArbitrum)}
                    className="flex w-full items-center justify-between gap-4 bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60">
                    <span className="inline-flex items-center gap-2">{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}{cta}</span>
                    <span className="font-editorial text-[24px] italic" aria-hidden="true">→</span>
                  </button>
                )}
              </div>
              <p className="m-0 mt-5 text-[13px] leading-[1.6] text-ed-muted">
                {isUsdc
                  ? "Your USDC waits under the charity’s wallet until it claims it, then 97.5% goes to the charity (98% if it has 1,000,000 C4C locked). Unclaimed after a year, it can come back to you. One signature approves the USDC and sends the gift."
                  : "Sent straight to the charity’s wallet, with no platform fee."}{" "}
                {gasFree ? "We pay the network fee." : "Plus a small Arbitrum network fee."} Blockchain payments are final.
              </p>
              {account && <p className="m-0 mt-3 break-all font-mono text-[12px] text-ed-muted">From {account.address}</p>}
              <p className="m-0 mt-3 break-all font-mono text-[12px] text-ed-muted">To {charity.wallet_address}</p>
              <p className="m-0 mt-4 text-[13px] text-ed-muted">
                Wallets on sanctions lists can’t give or receive. The charity issues donation acknowledgments. <Link to="/legal/donations">How donations work</Link>
              </p>
              {isUsdc && (
                <p className="m-0 mt-3 text-[13px] text-ed-muted">
                  Rather the charity didn't see your wallet? <Link to={`/give-privately?charity=${encodeURIComponent(charity.id)}`}>Give privately</Link>
                </p>
              )}
            </>
        </div>
        )}
      </section>
    </SitePage>
  );
};

export default Donate;
