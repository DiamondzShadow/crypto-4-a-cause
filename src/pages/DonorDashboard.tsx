import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import RoleSwitcher from "@/components/RoleSwitcher";
import DonorGifts from "@/components/DonorGifts";
import letter from "@/assets/photos/letter.webp";

interface DonorProfile {
  id: string;
  display_name: string | null;
  wallet_address: string | null;
  preferred_categories: string[];
  total_donated: number;
  onboarding_completed: boolean;
}

const DonorDashboard = () => {
  const [profile, setProfile] = useState<DonorProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      navigate("/donor-onboarding");
      return;
    }

    if (user) {
      fetchProfile();
    }
  }, [user, loading, navigate]);

  const fetchProfile = async () => {
    if (!user) return;

    const { data, error } = await api.donorProfile().then(
      (data) => ({ data, error: null }),
      (error) => ({ data: null, error }),
    );

    if (error) {
      console.error("Error fetching profile:", error);
    }

    if (!data) {
      // Redirect to onboarding if no profile
      navigate("/donor-onboarding");
      return;
    }

    setProfile(data);
    setIsLoading(false);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const formatAddress = (address: string | null) => {
    return address || "Not connected";
  };

  if (loading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ed-bg">
        <Loader2 className="h-8 w-8 animate-spin text-ed-brand" />
      </div>
    );
  }

  const interests = profile?.preferred_categories ?? [];

  // Same frame as the charity dashboard (design B): a quiet column on the left, the giving on the right.
  return (
    <div className="grid min-h-screen bg-ed-bg font-sans text-ed-ink antialiased md:grid-cols-[400px_minmax(0,1fr)]">
      <aside className="bg-ed-surface2">
        <div className="px-6 py-10 md:sticky md:top-0 md:max-h-screen md:overflow-y-auto md:px-14 md:py-12">
          <Link to="/" className="font-editorial text-[24px] text-ed-ink no-underline">Crypto 4 A Cause</Link>
          <h1 className="m-0 mt-12 font-editorial text-[48px] leading-[1] tracking-[-0.01em]">{profile?.display_name || "Your giving"}</h1>
          <p className="m-0 mt-3 font-editorial text-[19px] italic text-ed-muted">Donor dashboard</p>
          <nav aria-label="Dashboard" className="mt-10 border-t border-ed-ink">
            {[["gifts", "Your gifts"], ["wallet", "Wallet"], ...(interests.length ? [["interests", "Interests"]] : [])].map(([id, label]) => (
              <a key={id} href={`#${id}`} className="block border-b border-ed-line py-3.5 font-editorial text-[24px] text-ed-ink no-underline hover:text-ed-brand">{label}</a>
            ))}
            <Link to="/donate" className="block border-b border-ed-line py-3.5 font-editorial text-[24px] italic text-ed-brand no-underline">Give again →</Link>
          </nav>
          <figure className="m-0 mt-10 hidden md:block">
            <img src={letter} alt="A woman reading a handwritten letter by a window" className="aspect-[4/5] w-full object-cover" />
            <figcaption className="mt-3 font-editorial text-[15px] italic text-ed-muted">A letter, read twice.</figcaption>
          </figure>
          <div className="mt-10"><RoleSwitcher /></div>
          <p className="m-0 mt-6 break-all text-[13px] text-ed-muted">{user?.email ?? user?.wallets[0]}</p>
          <button type="button" onClick={handleSignOut} className="mt-2 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink underline underline-offset-4">Sign out</button>
        </div>
      </aside>

      <main className="px-6 py-12 md:px-16 md:py-16 lg:px-24">
        <div className="mx-auto flex max-w-[860px] flex-col gap-20">
          <section className="grid border-y border-ed-ink sm:grid-cols-2">
            <div className="py-8 sm:border-r sm:border-ed-line sm:pr-8">
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Given in C4C</p>
              <p className="m-0 mt-3 font-editorial text-[72px] leading-none tracking-[-0.02em] md:text-[96px]">{profile?.total_donated || 0}</p>
            </div>
            <div id="wallet" className="scroll-mt-10 border-t border-ed-line py-8 sm:border-t-0 sm:pl-8">
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your wallet</p>
              <p className="m-0 mt-4 break-all font-mono text-[14px] text-ed-ink">{formatAddress(profile?.wallet_address)}</p>
            </div>
          </section>

          <section id="gifts" className="scroll-mt-10">
            <DonorGifts />
          </section>

          {interests.length > 0 && (
            <section id="interests" className="scroll-mt-10 border-t border-ed-ink pt-5">
              <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Interests</p>
              <p className="m-0 mt-3 font-editorial text-[32px] leading-[1.2]">
                {interests.map((c) => c.replace("_", " ")).join(", ").replace(/^./, (x) => x.toUpperCase())}.
              </p>
              <Link to="/donate" className="mt-4 inline-block text-[16px] font-medium text-ed-brand underline underline-offset-[5px]">Find a charity in these →</Link>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

export default DonorDashboard;
