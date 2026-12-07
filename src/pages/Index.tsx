import { lazy, Suspense } from "react";
import SitePage from "@/components/site/SitePage";
import { HomeCover, HomeEssay, HomeForCharities, HomeGrants, HomeWays } from "@/components/home/Editorial";
import { HomeContracts, HomeEndowment, HomeFaq, HomeStats } from "@/components/home/HomeFacts";

// The live directory of approved charities loads after the cover paints.
const FeaturedCharities = lazy(() => import("@/components/FeaturedCharities"));

// The magazine first (cover, essay, three ways to give, for charities, grants), then the record: live figures, the
// charities, the endowment, every contract, questions.
const Index = () => (
  <SitePage overPhoto>
    <HomeCover />
    <HomeEssay />
    <HomeWays />
    <HomeForCharities />
    <HomeGrants />
    <HomeStats />
    <Suspense fallback={<div className="h-32" />}>
      <FeaturedCharities />
    </Suspense>
    <HomeEndowment />
    <HomeContracts />
    <HomeFaq />
  </SitePage>
);

export default Index;
