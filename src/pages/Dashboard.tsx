import { useState, useEffect } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { ReadOnly, ViewAsBanner, ViewAsProvider } from "@/lib/viewAs";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { api, type BtcPayout } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import BtcVaultPanel from "@/components/BtcVaultPanel";
import UsdcClaimPanel from "@/components/UsdcClaimPanel";
import CharityChecks from "@/components/CharityChecks";
import AlertsPanel from "@/components/AlertsPanel";
import RoleSwitcher from "@/components/RoleSwitcher";
import { smallCaps } from "@/components/site/SiteHeader";
import { Folio } from "@/components/site/editorial";
import office from "@/assets/photos/office.webp";
import keys from "@/assets/photos/keys.webp";

interface Application {
  id: string;
  organization_name: string;
  category: string;
  status: string;
  created_at: string;
  contact_email: string;
  wallet_address: string | null;
  btc_payout?: BtcPayout;
  btc_vault?: { xpub: string } | null;
  alert_email?: boolean;
}

const STATUS: Record<string, string> = { pending: "In review", under_review: "In review", approved: "Approved", rejected: "Not approved" };

const Dashboard = () => {
  const { user, loading, signOut } = useAuth();
  const viewAs = useParams().id ?? null; // /admin/as/:id: the review desk viewing this charity's dashboard
  const [applications, setApplications] = useState<Application[]>([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const navigate = useNavigate();
  const { toast } = useToast();

  // Redirect if not logged in
  useEffect(() => {
    if (!loading && !user) {
      navigate("/auth");
    }
  }, [user, loading, navigate]);

  // Fetch applications
  useEffect(() => {
    const fetchApplications = async () => {
      if (!user) return;

      const { data, error } = await (viewAs ? api.adminApplication(viewAs).then((a) => [a]) : api.myApplications()).then(
        (data) => ({ data, error: null }),
        (error) => ({ data: null, error }),
      );

      if (error) {
        toast({
          title: "Error",
          description: "Failed to load your applications.",
          variant: "destructive",
        });
      } else {
        setApplications(data || []);
      }
      setLoadingApps(false);
    };

    if (user) {
      fetchApplications();
    }
  }, [user, toast, viewAs]);

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ed-bg">
        <Loader2 className="h-8 w-8 animate-spin text-ed-brand" />
      </div>
    );
  }

  const approved = applications.filter((a) => a.status === "approved" && a.wallet_address);
  const lead = approved[0] ?? applications[0];
  const sections = [
    ["gifts", "Gifts", approved.length > 0],
    ["vault", "Bitcoin vault", approved.length > 0],
    ["wallet", "Wallet", approved.length > 0],
    ["alerts", "Alerts", approved.length > 0],
    ["applications", approved.length ? "Verification" : "Application", true],
  ].filter(([, , show]) => show) as [string, string, boolean][];

  const walletLink = viewAs ? `/admin/as/${viewAs}/wallet` : "/dashboard/wallet";
  // Design B (owner-approved Figma, 2026-12-06): a quiet column on the left, the work on the right.
  return (
    <ViewAsProvider value={viewAs}>
    {viewAs && lead && <ViewAsBanner id={viewAs} name={lead.organization_name} />}
    <ReadOnly on={!!viewAs}>
    <div className="grid min-h-screen bg-ed-bg font-sans text-ed-ink antialiased md:grid-cols-[400px_minmax(0,1fr)]">
      <aside className="bg-ed-surface2">
        <div className="px-6 py-10 md:sticky md:top-0 md:max-h-screen md:overflow-y-auto md:px-14 md:py-12">
        <Link to="/" className="font-editorial text-[24px] text-ed-ink no-underline">Crypto 4 A Cause</Link>
        <h1 className="m-0 mt-12 font-editorial text-[48px] leading-[1] tracking-[-0.01em]">{lead?.organization_name ?? "Your charity"}</h1>
        <p className="m-0 mt-3 font-editorial text-[19px] italic text-ed-muted">Charity dashboard</p>
        <nav aria-label="Dashboard" className="mt-10 border-t border-ed-ink">
          {sections.map(([id, label]) => id === "wallet" ? (
            <Link key={id} to={walletLink} className="block border-b border-ed-line py-3.5 font-editorial text-[24px] text-ed-ink no-underline hover:text-ed-brand">{label} →</Link>
          ) : (
            <a key={id} href={`#${id}`} className="block border-b border-ed-line py-3.5 font-editorial text-[24px] text-ed-ink no-underline hover:text-ed-brand">{label}</a>
          ))}
        </nav>
        <figure className="m-0 mt-10 hidden md:block">
          <img src={office} alt="A woman reading papers at a desk in a small nonprofit office" className="aspect-[4/5] w-full object-cover" />
          <figcaption className="mt-3 font-editorial text-[15px] italic text-ed-muted">The Tuesday paperwork.</figcaption>
        </figure>
        {!viewAs && (<>
        <div className="mt-10"><RoleSwitcher /></div>
        <p className="m-0 mt-6 break-all text-[13px] text-ed-muted">{user?.email ?? user?.wallets[0]}</p>
        <button type="button" onClick={handleSignOut} className={`mt-2 ${smallCaps} text-ed-ink underline underline-offset-4`}>Sign out</button>
        </>)}
        </div>
      </aside>

      <main className="px-6 py-12 md:px-16 md:py-16 lg:px-24">
        <div className="mx-auto flex max-w-[860px] flex-col gap-20">
          {approved.length > 0 && (
            <section id="gifts" className="scroll-mt-10 flex flex-col gap-10">
              {approved.map((a) => <UsdcClaimPanel key={`usdc-${a.id}`} application={a} />)}
            </section>
          )}

          {approved.length > 0 && (
            <section id="vault" className="scroll-mt-10 grid gap-10 md:grid-cols-[300px_minmax(0,1fr)]">
              <figure className="m-0">
                <img src={keys} alt="Two old brass keys on linen beside a wooden box" className="aspect-square w-full object-cover" />
                <figcaption className="mt-3 font-editorial text-[15px] italic text-ed-muted">Two keys, kept apart.</figcaption>
              </figure>
              <div className="flex flex-col gap-10">
                {approved.map((a) => <BtcVaultPanel key={`vault-${a.id}`} application={a} />)}
              </div>
            </section>
          )}

          {approved.length > 0 && (
            <section id="wallet" className="scroll-mt-10 border-t border-ed-ink pt-5">
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your wallet</p>
              {approved.map((a) => (
                <p key={a.id} className="m-0 mt-3 break-all font-mono text-[14px]">{a.wallet_address}</p>
              ))}
              <Link to={walletLink} className="mt-4 inline-block text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Balances, Bitcoin payouts and payout wallet →</Link>
            </section>
          )}

          {approved.length > 0 && (
            <section id="alerts" className="scroll-mt-10">
              <AlertsPanel applications={approved} />
            </section>
          )}

          <section id="applications" className="scroll-mt-10">
            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-ed-ink pt-5">
              <div>
                <Folio>{approved.length ? "Verification" : "Your application"}</Folio>
                <h2 className="m-0 mt-2 font-editorial text-[40px] leading-[1.05]">Everything donors see about you, checked.</h2>
              </div>
              <Link to="/apply" className="text-[16px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">New application →</Link>
            </div>
            {loadingApps ? (
              <p className="m-0 mt-8 font-editorial text-[22px] italic text-ed-muted">Loading…</p>
            ) : applications.length === 0 ? (
              <div className="mt-8 border-y border-ed-line py-10">
                <p className="m-0 font-editorial text-[30px]">No application yet.</p>
                <p className="m-0 mt-2 text-[16px] text-ed-muted">List your organization: about twenty minutes, plus business verification.</p>
                <Link to="/apply" className="mt-6 inline-block text-[17px] font-medium text-ed-brand underline underline-offset-[5px]">Start an application →</Link>
              </div>
            ) : (
              <div className="mt-6 flex flex-col">
                {applications.map((app) => {
                  const canEdit = app.status === "pending" || app.status === "under_review";
                  return (
                    <article key={app.id} className="border-b border-ed-line py-8">
                      <div className="flex flex-wrap items-baseline justify-between gap-4">
                        <div>
                          <h3 className="m-0 font-editorial text-[30px] leading-tight">{app.organization_name}</h3>
                          <p className="m-0 mt-1 text-[14px] text-ed-muted">
                            {app.category.replace("_", " ")} · submitted {new Date(app.created_at).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="flex items-baseline gap-6">
                          {canEdit && <Link to={`/application/${app.id}/edit`} className="text-[15px] text-ed-ink underline underline-offset-4">Edit</Link>}
                          <span className={`font-editorial text-[20px] italic ${app.status === "approved" ? "text-ed-brand" : app.status === "rejected" ? "text-destructive" : "text-ed-muted"}`}>{STATUS[app.status] ?? app.status}</span>
                        </div>
                      </div>
                      {app.status !== "rejected" && (
                        <div className="mt-6">
                          <CharityChecks application={app} />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
    </ReadOnly>
    </ViewAsProvider>
  );
};

export default Dashboard;
