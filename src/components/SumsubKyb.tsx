import { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { kybToken } from "@/lib/verify";

const SDK_SRC = "https://static.sumsub.com/idensic/static/sns-websdk-builder.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadSdk(): Promise<any> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = (window as any).snsWebSdk;
    if (existing) return resolve(existing);
    const s = document.createElement("script");
    s.src = SDK_SRC;
    s.async = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    s.onload = () => resolve((window as any).snsWebSdk);
    s.onerror = () => reject(new Error("Failed to load Sumsub SDK"));
    document.body.appendChild(s);
  });
}

/**
 * Launches the Sumsub KYB (business verification) flow for a submitted charity application.
 * The token comes from the sumsub-kyb-token edge function; Sumsub holds all documents. Degrades
 * gracefully to an email-link message if the backend isn't configured/deployed yet.
 */
const SumsubKyb = ({ applicationId }: { applicationId: string }) => {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const getToken = async () => {
      const { token } = await kybToken(applicationId);
      return token;
    };
    (async () => {
      try {
        const token = await getToken();
        const snsWebSdk = await loadSdk();
        if (cancelled) return;
        snsWebSdk
          .init(token, getToken)
          .withConf({ lang: "en" })
          .build()
          .launch("#sumsub-websdk-container");
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applicationId]);

  return (
    <div>
      {state === "loading" && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Preparing business verification…
        </div>
      )}
      {state === "error" && (
        <div className="rounded-none border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <ShieldCheck className="mb-2 h-5 w-5 text-accent" />
          Business verification will open shortly — if it doesn't, our team will email you a secure
          link to verify your organization. Your application is saved.
        </div>
      )}
      <div id="sumsub-websdk-container" />
    </div>
  );
};

export default SumsubKyb;
