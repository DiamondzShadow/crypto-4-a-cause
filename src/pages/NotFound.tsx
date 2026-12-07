import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import SitePage from "@/components/site/SitePage";
import { ArrowLink, PageHead } from "@/components/site/editorial";
import chair from "@/assets/photos/chair.webp";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <SitePage>
      <PageHead
        folio="No. 404"
        title={<>Nothing<br />on this page.</>}
        lede="The link you followed doesn’t lead anywhere. The charities are still where you left them."
        photo={chair}
        alt="An empty wooden chair by a window"
        caption="Someone was just here."
      >
        <div className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
          <ArrowLink to="/donate">Choose a charity</ArrowLink>
          <ArrowLink to="/" className="!text-ed-ink">Home</ArrowLink>
        </div>
      </PageHead>
    </SitePage>
  );
};

export default NotFound;
