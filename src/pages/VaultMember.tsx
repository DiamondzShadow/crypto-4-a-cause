// A backup person's way into a charity's Bitcoin vault: claim, and manage their own Face ID.
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import SitePage from "@/components/site/SitePage";
import { Folio, wrap } from "@/components/site/editorial";
import BtcVaultPanel from "@/components/BtcVaultPanel";

const VaultMember = () => {
  const { id = "" } = useParams();
  const { user, loading } = useAuth();
  const mine = useQuery({ queryKey: ["my-vaults"], queryFn: () => api.myVaults(), enabled: !!user });
  const v = mine.data?.vaults.find((x) => x.application_id === id);
  return (
    <SitePage>
      <section className={`${wrap} max-w-[980px] py-16`}>
        <Folio>Bitcoin vault · Backup person</Folio>
        {loading || mine.isLoading ? <Loader2 className="mt-6 h-5 w-5 animate-spin" aria-label="Loading" />
          : !user ? <p className="m-0 mt-6 text-[17px] text-ed-muted"><Link to="/auth" className="text-ed-brand underline underline-offset-4">Sign in</Link> to open this vault.</p>
          : !v ? <p className="m-0 mt-6 text-[17px] text-ed-muted">You’re not a backup person for this vault.</p>
          : v.status === "pending" ? (
            <>
              <h1 className="m-0 mt-4 font-editorial text-[48px] leading-[1] text-ed-ink">{v.organization_name}</h1>
              <p className="m-0 mt-6 max-w-[600px] text-[17px] leading-relaxed text-ed-muted">Your Face ID is added. You can claim once the vault’s key holder confirms you.</p>
            </>
          ) : (
            <div className="mt-6"><BtcVaultPanel application={{ id: v.application_id, organization_name: v.organization_name }} /></div>
          )}
      </section>
    </SitePage>
  );
};

export default VaultMember;
