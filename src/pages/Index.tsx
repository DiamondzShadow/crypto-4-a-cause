import { lazy, Suspense, useState } from "react";
import SiteFooter from "@/components/site/SiteFooter";
import { HomeGrants } from "@/components/home/Editorial";
import { HomeContracts, HomeEndowment, HomeFaq, HomeStats } from "@/components/home/HomeFacts";
import C4COnyx, { ONYX_THEMES, type OnyxTheme } from "@/components/onyx/C4COnyx";

const FeaturedCharities = lazy(() => import("@/components/FeaturedCharities"));

const KEY = "c4c_theme";
const saved = (): OnyxTheme => {
  try {
    const v = localStorage.getItem(KEY);
    return ONYX_THEMES.includes(v as OnyxTheme) ? (v as OnyxTheme) : "Photo";
  } catch {
    return "Photo";
  }
};

/** The homepage, from the Onyx Office design file C4C-Site: the flower, its roots and the garden over the cover, essay,
 *  three ways and "For charities", in Photo, Paper or Ink (switch at the foot of the cover); then the live record:
 *  grants, figures, the charities, the endowment, every contract, questions. */
const Index = () => {
  const [theme, setTheme] = useState<OnyxTheme>(saved);
  const pick = (t: OnyxTheme) => {
    setTheme(t);
    try { localStorage.setItem(KEY, t); } catch { /* private mode: the choice lasts for this visit */ }
  };
  return (
    <>
      <C4COnyx theme={theme} onTheme={pick} />
      <div className="bg-ed-bg pt-24 font-sans text-ed-ink antialiased md:pt-32">
        <HomeGrants />
        <HomeStats />
        <Suspense fallback={<div className="h-32" />}>
          <FeaturedCharities />
        </Suspense>
        <HomeEndowment />
        <HomeContracts />
        <HomeFaq />
        <SiteFooter />
      </div>
    </>
  );
};

export default Index;
