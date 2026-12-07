import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useActiveAccount } from "thirdweb/react";
import { arbitrumChain, explorer, FOUNDER_PASS, FOUNDER_TIERS } from "@/lib/contracts";
import { readOwnedPasses } from "@/lib/lock";
import SitePage from "@/components/site/SitePage";
import WalletButton from "@/components/site/WalletButton";
import { Folio, wrap } from "@/components/site/editorial";
import cards from "@/assets/photos/founders.webp";

const NUMERALS = ["I.", "II.", "III.", "IV."];

const Founders = () => {
  const account = useActiveAccount();
  const mine = useQuery({ queryKey: ["passes", account?.address], queryFn: () => readOwnedPasses(account!.address), enabled: !!account });
  const total = FOUNDER_TIERS.reduce((n, t) => n + t.count, 0);

  return (
    <SitePage overPhoto>
      {/* Cover: the seventy place cards */}
      <section className="relative isolate min-h-[560px] overflow-hidden bg-ed-ink md:min-h-[720px]">
        <img src={cards} alt="Rows of small handwritten place cards on a long wooden table in late light" className="absolute inset-0 -z-10 h-full w-full object-cover" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(13,10,8,0.5)_0%,rgba(13,10,8,0)_30%,rgba(13,10,8,0)_50%,rgba(13,10,8,0.66)_100%)]" />
        <div className={`${wrap} flex min-h-[460px] flex-col justify-end pb-12 md:min-h-[620px] md:pb-16`}>
          <Folio light>The C4C Founder Pass</Folio>
          <h1 className="m-0 mt-4 max-w-[980px] font-editorial text-[52px] leading-[0.95] tracking-[-0.02em] text-white md:text-[104px]">
            Seventy places<br />at the table.
          </h1>
        </div>
      </section>

      <section className={`${wrap} grid gap-12 py-20 md:grid-cols-12 md:gap-8 md:py-28`}>
        <div className="md:col-span-4">
          <Folio>No. 01 — The edition</Folio>
          <p className="m-0 mt-4 font-editorial text-[140px] leading-[0.85] tracking-[-0.04em] md:text-[180px]">{total}</p>
          <p className="m-0 mt-4 max-w-[280px] font-editorial text-[19px] italic leading-[1.4] text-ed-muted">passes, one for each edition of the 2023 collections. No more will ever be made.</p>
        </div>
        <div className="md:col-span-7 md:col-start-6">
          <p className="m-0 font-editorial text-[30px] leading-[1.28] md:text-[34px]">
            For the people who backed Crypto 4 A Cause from the start. Holders of the 2023 NFTs received theirs; the rest go to early donors and to charities.
          </p>
          <ol className="m-0 mt-12 list-none border-t border-ed-ink p-0">
            {FOUNDER_TIERS.map((t, i) => (
              <li key={t.name} className="grid grid-cols-[48px_1fr_auto] items-baseline gap-4 border-b border-ed-line py-5">
                <span className="font-editorial text-[22px] italic text-ed-brand">{NUMERALS[i] ?? `${i + 1}.`}</span>
                <span className="font-editorial text-[30px] leading-tight">{t.name}</span>
                <span className="text-[15px] text-ed-muted">{t.count} passes</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className={`${wrap} grid gap-14 pb-24 md:grid-cols-12 md:gap-8`}>
        <div className="border-t border-ed-ink pt-6 md:col-span-6">
          <Folio>No. 02</Folio>
          <h2 className="m-0 mt-2 font-editorial text-[40px] leading-[1.05]">What a pass does</h2>
          <ul className="m-0 mt-6 list-none border-t border-ed-line p-0">
            {["Deposit it with a C4C lock for 25% more voting power", "A founder mark on your crypto4ac.com profile", "Your name in the founders list, if you choose"].map((x) => (
              <li key={x} className="border-b border-ed-line py-4 font-editorial text-[22px]">{x}</li>
            ))}
          </ul>
          <p className="m-0 mt-6 max-w-[520px] text-[14px] leading-[1.6] text-ed-muted">
            A pass is a collectible and a mark of standing. It carries no financial rights, and it replaces the staking language in the 2023 collection descriptions. <Link to="/legal/c4c">C4C disclosure</Link>
          </p>
        </div>
        <div className="border-t border-ed-ink pt-6 md:col-span-5 md:col-start-8">
          <Folio>No. 03</Folio>
          <h2 className="m-0 mt-2 font-editorial text-[40px] leading-[1.05]">Check your wallet</h2>
          <div className="mt-6 flex flex-col gap-4">
            {!account ? (
              <>
                <p className="m-0 text-[16px] leading-[1.65] text-[#3A352F]">Passes live on Arbitrum. Connect to see yours. Early donors and charities receive the passes the Safe holds.</p>
                <div><WalletButton chain={arbitrumChain} /></div>
              </>
            ) : mine.isLoading ? (
              <p className="m-0 font-editorial text-[22px] italic text-ed-muted">Checking your wallet…</p>
            ) : (mine.data?.length ?? 0) === 0 ? (
              <p className="m-0 text-[16px] leading-[1.65] text-[#3A352F]">No Founder Pass in this wallet. Early donors and charities receive the passes the Safe holds.</p>
            ) : (
              <>
                <p className="m-0 font-editorial text-[26px] leading-tight">
                  You hold {mine.data!.length === 1 ? "a Founder Pass" : `${mine.data!.length} Founder Passes`}:{" "}
                  {mine.data!.map((p) => <span key={p.id} className="italic text-ed-brand">#{p.id} {p.tier} </span>)}
                </p>
                <Link to="/lock" className="self-start text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Deposit it with a lock →</Link>
              </>
            )}
            <a href={explorer.arbAddress(FOUNDER_PASS)} target="_blank" rel="noopener noreferrer" className="mt-2 break-all font-mono text-[12px] text-ed-muted">
              Contract {FOUNDER_PASS}
            </a>
          </div>
        </div>
      </section>
    </SitePage>
  );
};

export default Founders;
