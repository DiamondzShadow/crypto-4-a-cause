import { Link, useLocation } from "react-router-dom";

/** Charity | Donor switch shown on both dashboards: two small-caps links, the current one underlined. */
const RoleSwitcher = () => {
  const { pathname } = useLocation();
  const isDonor = pathname.startsWith("/donor");
  const base = "text-[11px] font-medium uppercase tracking-[0.14em] no-underline";
  const on = "text-ed-ink underline decoration-1 underline-offset-[6px]";
  const off = "text-ed-muted hover:text-ed-ink";
  return (
    <nav aria-label="Dashboard view" className="flex items-center gap-6">
      <Link to="/dashboard" aria-current={!isDonor ? "page" : undefined} className={`${base} ${!isDonor ? on : off}`}>Charity</Link>
      <Link to="/donor-dashboard" aria-current={isDonor ? "page" : undefined} className={`${base} ${isDonor ? on : off}`}>Donor</Link>
    </nav>
  );
};

export default RoleSwitcher;
