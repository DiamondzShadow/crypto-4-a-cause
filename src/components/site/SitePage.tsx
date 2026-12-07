import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";

/** Page frame: editorial masthead, paper ground, colophon. `overPhoto` lays the masthead over a full-bleed photograph. */
const SitePage = ({ children, headerRight, overPhoto = false }: { children: React.ReactNode; headerRight?: React.ReactNode; overPhoto?: boolean }) => (
  <div className="relative flex min-h-screen flex-col bg-ed-bg font-sans text-ed-ink antialiased">
    <SiteHeader right={headerRight} light={overPhoto} />
    <main className="flex-1">{children}</main>
    <SiteFooter />
  </div>
);

export default SitePage;
