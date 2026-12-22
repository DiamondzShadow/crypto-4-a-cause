// What's verified about a charity and what's left, as one list. The charity sees it on its dashboard (with the
// actions it can take: prove the payout wallet again, request a new payout wallet); the reviewer sees the same list
// on the admin page. The server enforces the same checks when approving (server/src/charityChecks.ts).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import { useActiveAccount } from "thirdweb/react";
import { api, type CharityCheck } from "@/lib/api";
import { arbitrumChain, thirdwebConfigured } from "@/lib/c4c";
import { ownershipMessage } from "@/lib/verify";
import WalletButton from "@/components/site/WalletButton";
import SumsubKyb from "@/components/SumsubKyb";
import ChurchStatement from "@/components/ChurchStatement";
import type { RouteDetails } from "@/lib/api";

const nonce = () => crypto.randomUUID();

export const CheckRows = ({ checks }: { checks: CharityCheck[] }) => (
  <ul className="m-0 list-none space-y-2 p-0">
    {checks.map((c) => {
      const Icon = c.ok ? CheckCircle2 : c.kind === "advice" ? Info : c.kind === "review" ? AlertTriangle : XCircle;
      const tone = c.ok ? "text-ed-brand" : c.kind === "advice" ? "text-muted-foreground" : "text-[#8A5A14]";
      return (
        <li key={c.key} className="flex items-start gap-2 text-sm">
          <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} aria-hidden="true" />
          <span>
            <span className="font-medium text-foreground">{c.label}</span>
            {c.kind === "review" && !c.ok ? <span className="text-xs text-[#8A5A14]"> · reviewer decides</span> : null}
            {c.detail ? <span className="block break-words text-xs text-muted-foreground">{c.detail}</span> : null}
          </span>
        </li>
      );
    })}
  </ul>
);

/** The charity's own checklist, with the actions it can take. */
const CharityChecks = ({ application }: { application: { id: string; status: string; wallet_address?: string | null; organization_name?: string } & RouteDetails }) => {
  const qc = useQueryClient();
  const account = useActiveAccount();
  const [busy, setBusy] = useState<"" | "proof">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kybOpen, setKybOpen] = useState(false);
  const q = useQuery({ queryKey: ["app-checks", application.id], queryFn: () => api.applicationChecks(application.id), staleTime: 30_000 });
  const checks = q.data?.checks ?? [];
  const walletCheck = checks.find((c) => c.key === "wallet");
  const payout = (application.wallet_address ?? "").toLowerCase();
  const connected = account?.address.toLowerCase() ?? "";

  const run = async (kind: "proof", f: () => Promise<string>) => {
    setBusy(kind);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await f() });
      await qc.invalidateQueries({ queryKey: ["app-checks", application.id] });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg({ ok: false, text: /reject|denied|cancel/i.test(m) ? "Canceled." : m });
    } finally {
      setBusy("");
    }
  };

  const proveWallet = () => run("proof", async () => {
    const n = nonce();
    const signature = await account!.signMessage({ message: ownershipMessage(n) });
    await api.walletProof(application.id, n, signature);
    return "Payout wallet proven.";
  });


  if (q.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading checks…</p>;
  if (!q.data) return null;

  return (
    <div className="space-y-4">
      <CheckRows checks={checks} />

      {walletCheck && !walletCheck.ok && thirdwebConfigured && (
        <div className="border-y border-ed-line py-5 text-[15px]">
          <p className="m-0 mb-3 font-editorial text-[24px] leading-tight">Prove your payout wallet</p>
          {!account ? (
            <WalletButton chain={arbitrumChain} />
          ) : connected !== payout ? (
            <p className="m-0 text-[#8A5A14]">Connect your payout wallet {application.wallet_address} to sign. The wallet connected now is a different one.</p>
          ) : (
            <button type="button" disabled={!!busy} onClick={proveWallet} className="inline-flex items-center gap-2 bg-ed-brand px-5 py-3 font-medium text-white hover:bg-[#24402F] disabled:opacity-50">
              {busy === "proof" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Sign to prove it
            </button>
          )}
        </div>
      )}

      {checks.some((c) => c.key === "church_statement") && (
        <ChurchStatement applicationId={application.id} org={application.organization_name ?? "your church"}
          signed={application.church?.statement} ok={!!checks.find((c) => c.key === "church_statement")?.ok} />
      )}

      {checks.some((c) => c.key === "kyb" && !c.ok && !/waiting|rejected/i.test(c.detail ?? "")) && (
        <div className="border-y border-ed-line py-5 text-[15px]">
          <p className="m-0 mb-3 font-editorial text-[24px] leading-tight">Business verification</p>
          {kybOpen ? <SumsubKyb applicationId={application.id} /> : (
            <button type="button" onClick={() => setKybOpen(true)} className="bg-ed-brand px-5 py-3 font-medium text-white hover:bg-[#24402F]">
              Start or continue
            </button>
          )}
        </div>
      )}

      {application.status === "approved" && (
        <p className="m-0 text-[15px] text-ed-muted">
          Need a new payout wallet? <a href="/dashboard/wallet#change" className="text-ed-brand underline underline-offset-4">Request a change on your wallet page →</a>
        </p>
      )}

      {msg && <p className={`m-0 text-sm ${msg.ok ? "text-ed-brand" : "text-destructive"}`}>{msg.text}</p>}
    </div>
  );
};

export default CharityChecks;
