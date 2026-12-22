// The review desk's frame (owner-approved Figma "Admin — Option A", 2026-12-07): small-caps sections on the left of
// the masthead, the wordmark in the middle, the desk and sign-out on the right. Admins only; the server refuses
// every admin call from anyone else as well.
import { useEffect } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { api, type AdminChecks, type AdminApplication } from "@/lib/api";
import SiteFooter from "@/components/site/SiteFooter";
import { PageHead } from "@/components/site/editorial";
import SitePage from "@/components/site/SitePage";

const NAV = [["Queue", "/admin"], ["Charities", "/admin/charities"], ["Gifts", "/admin/gifts"], ["Bitcoin", "/admin/bitcoin"], ["Wallet changes", "/admin/wallet-changes"]] as const;
const caps = "text-[11px] font-medium uppercase tracking-[0.14em]";

export const AdminShell = ({ children }: { children: React.ReactNode }) => {
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (!loading && !user) navigate("/auth"); }, [user, loading, navigate]);

  if (loading || !user) return <div className="flex min-h-screen items-center justify-center bg-ed-bg"><Loader2 className="h-8 w-8 animate-spin text-ed-brand" /></div>;
  if (!user.roles.includes("admin")) {
    return (
      <SitePage>
        <PageHead folio="Review desk" title="Admins only." lede="This part of the site is for the Foundation’s reviewers.">
          <Link to="/" className="mt-8 inline-block text-[17px] font-medium text-ed-brand underline underline-offset-[5px]">Home →</Link>
        </PageHead>
      </SitePage>
    );
  }
  return (
    <div className="flex min-h-screen flex-col bg-ed-bg font-sans text-ed-ink antialiased">
      <header className="mx-auto w-full max-w-[1440px] px-6 md:px-[6.6%]">
        <div className="grid grid-cols-1 items-center gap-4 border-b border-ed-ink py-6 md:h-[100px] md:grid-cols-[1fr_auto_1fr] md:py-0">
          <nav aria-label="Review desk" className="flex flex-wrap gap-x-7 gap-y-2">
            {NAV.map(([label, to]) => (
              <NavLink key={to} to={to} end={to === "/admin"}
                className={({ isActive }) => `${caps} no-underline ${isActive ? "text-ed-ink underline decoration-1 underline-offset-[6px]" : "text-ed-muted hover:text-ed-ink"}`}>
                {label}
              </NavLink>
            ))}
          </nav>
          <Link to="/" className="hidden font-editorial text-[30px] leading-none text-ed-ink no-underline md:block">Crypto 4 A Cause</Link>
          <div className={`${caps} flex justify-start gap-2 md:justify-end`}>
            <span className="text-ed-muted">Review desk ·</span>
            <button type="button" onClick={async () => { await signOut(); navigate("/"); }} className="uppercase text-ed-ink underline-offset-[6px] hover:underline">Sign out</button>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
};

/** Every application with its checks (50 at a time), for the queue and the lists. */
export const useAdminApps = (enabled = true) => {
  const apps = useQuery({ queryKey: ["admin-apps"], queryFn: () => api.adminApplications() as Promise<AdminApplication[]>, enabled });
  const checks = useQuery({
    queryKey: ["admin-checks", (apps.data ?? []).map((a) => a.id).join(",")],
    enabled: !!apps.data?.length,
    queryFn: async () => {
      const list = apps.data ?? [];
      const map: Record<string, AdminChecks> = {};
      for (let i = 0; i < list.length; i += 50) for (const r of await api.adminChecks(list.slice(i, i + 50).map((a) => a.id)).catch(() => [])) map[r.id] = r;
      return map;
    },
  });
  return { apps, checks: checks.data ?? {}, checksLoading: checks.isLoading };
};

export const money = (n: number) => `$${n.toLocaleString("en-US", n >= 1000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const ageDays = (d: string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000));
export const CATEGORY: Record<string, string> = { education: "Education", health: "Health", environment: "Environment", humanitarian: "Humanitarian", animals: "Animals", arts_culture: "Arts & Culture", community: "Community", religious: "Religious", other: "Other" };
export { caps };
