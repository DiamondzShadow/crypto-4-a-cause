import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

// Editorial masthead (owner-approved Figma, 2026-12-06): small-caps links either side of a centered serif wordmark,
// over a hairline. No logo tile, no pill buttons.
const LEFT = [
  { label: "Give", to: "/donate" },
  { label: "Grants", to: "/govern" },
  { label: "Lock C4C", to: "/lock" },
];
const RIGHT = [
  { label: "For charities", to: "/apply" },
  { label: "Founders", to: "/founders" },
];

/** The serif wordmark. */
export const Logo = ({ light = false }: { light?: boolean }) => (
  <Link to="/" className={`font-editorial text-[30px] leading-none tracking-[-0.01em] no-underline ${light ? "text-white" : "text-ed-ink"}`} aria-label="Crypto 4 A Cause, home">
    Crypto 4 A Cause
  </Link>
);

/** A small-caps label: section folios, nav links, field labels. */
export const smallCaps = "text-[11px] font-medium uppercase tracking-[0.14em]";

export const btnPrimary = "inline-flex items-center justify-between gap-6 bg-ed-brand px-6 py-4 text-[16px] font-medium text-white no-underline hover:bg-[#24402F] disabled:cursor-not-allowed disabled:opacity-60";
export const btnGhost = "inline-flex items-center justify-center gap-2 border border-ed-ink px-5 py-3 text-[15px] font-medium text-ed-ink no-underline hover:bg-ed-ink hover:text-ed-bg";

/** The site masthead. `right` replaces the account link (e.g. a wallet button). `light` sets it over a photograph. */
const SiteHeader = ({ right, light = false }: { right?: React.ReactNode; light?: boolean }) => {
  const [open, setOpen] = useState(false);
  const { user, loading, signOut } = useAuth();
  const homeLabel = !user ? "Sign in" : user.home === "/admin" ? "Review desk" : user.home ? "Dashboard" : "Account";
  const homeTo = !user ? "/auth" : user.home ?? "/auth";
  const tone = light ? "text-white" : "text-ed-ink";
  const link = ({ isActive }: { isActive: boolean }) =>
    `${smallCaps} no-underline ${tone} ${isActive ? "underline decoration-1 underline-offset-[6px]" : "hover:underline hover:decoration-1 hover:underline-offset-[6px]"}`;
  const out = <button type="button" onClick={() => void signOut()} className={`${smallCaps} ${tone} opacity-70 hover:opacity-100`}>Sign out</button>;
  const account = right ?? (!loading && (
    <span className="flex items-center gap-9">
      <NavLink to={homeTo} className={link}>{homeLabel}</NavLink>
      {user && out}
    </span>
  ));
  return (
    <header className={light ? "absolute inset-x-0 top-0 z-50" : "relative z-50 bg-ed-bg"}>
      <div className="mx-auto max-w-[1440px] px-6 md:px-[6.6%]">
        <div className={`grid h-[100px] grid-cols-[1fr_auto_1fr] items-center gap-4 border-b ${light ? "border-white/70" : "border-ed-ink"}`}>
          <nav aria-label="Main" className="hidden items-center gap-9 md:flex">
            {LEFT.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}
          </nav>
          <div className="md:hidden" />
          <Logo light={light} />
          <div className="hidden items-center justify-end gap-9 md:flex">
            {RIGHT.map((n) => <NavLink key={n.to} to={n.to} className={link}>{n.label}</NavLink>)}
            {account}
          </div>
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={`justify-self-end p-2 md:hidden ${tone}`}
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <nav aria-label="Main" className="flex flex-col bg-ed-bg pb-5 md:hidden">
            {[...LEFT, ...RIGHT].map((n) => (
              <NavLink key={n.to} to={n.to} onClick={() => setOpen(false)} className="block border-b border-ed-line py-4 font-editorial text-[24px] text-ed-ink no-underline">
                {n.label}
              </NavLink>
            ))}
            <div className="mt-4 flex items-baseline justify-between">{right ?? (!loading && <Link to={homeTo} onClick={() => setOpen(false)} className="font-editorial text-[24px] text-ed-ink">{homeLabel}</Link>)}{!right && user && <button type="button" onClick={() => { setOpen(false); void signOut(); }} className={`${smallCaps} text-ed-ink`}>Sign out</button>}</div>
          </nav>
        )}
      </div>
    </header>
  );
};

export default SiteHeader;
