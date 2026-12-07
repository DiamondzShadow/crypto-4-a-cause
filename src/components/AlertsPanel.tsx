// Alerts for the signed-in charity: new donations, Bitcoin waiting in its vault, claims sent. Shown on the
// dashboard; also emailed to the charity's contact address when email is switched on.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useViewAs } from "@/lib/viewAs";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { api } from "@/lib/api";

const when = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const AlertsPanel = ({ applications }: { applications: { id: string; organization_name: string; alert_email?: boolean }[] }) => {
  const qc = useQueryClient();
  const viewAs = useViewAs();
  const alerts = useQuery({ queryKey: ["alerts", viewAs], queryFn: () => (viewAs ? api.adminAlerts(viewAs) : api.alerts()), refetchInterval: 60_000 });
  const [emailOn, setEmailOn] = useState<Record<string, boolean>>(() => Object.fromEntries(applications.map((a) => [a.id, a.alert_email !== false])));
  const [busy, setBusy] = useState(false);
  const data = alerts.data;
  const markAll = async () => {
    setBusy(true);
    try { await api.readAlerts(); await qc.invalidateQueries({ queryKey: ["alerts"] }); } finally { setBusy(false); }
  };
  const toggle = async (id: string) => {
    const next = !emailOn[id];
    setEmailOn((m) => ({ ...m, [id]: next }));
    try { await api.setAlertEmail(id, next); } catch { setEmailOn((m) => ({ ...m, [id]: !next })); }
  };
  return (
    <div className="border-t border-ed-ink pt-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="hidden">
            <Bell className="h-4 w-4 text-accent" />
            {!!data?.unread && (
              <span className="absolute -right-1.5 -top-1.5 rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground" aria-label={`${data.unread} unread`}>
                {data.unread}
              </span>
            )}
          </div>
          <p className="font-editorial text-[32px] leading-tight text-card-foreground">Alerts</p>
        </div>
        {!!data?.unread && (
          <button type="button" disabled={busy} onClick={() => void markAll()} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-accent">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />} Mark all read
          </button>
        )}
      </div>
      {alerts.isLoading && <Loader2 className="mt-4 h-5 w-5 animate-spin text-accent" aria-label="Loading" />}
      {data && data.alerts.length === 0 && <p className="mb-0 mt-4 text-sm text-muted-foreground">No alerts yet. You'll see each donation here as it arrives.</p>}
      {data && data.alerts.length > 0 && (
        <ul className="m-0 mt-4 flex max-h-80 list-none flex-col gap-2 overflow-y-auto p-0">
          {data.alerts.map((a) => (
            <li key={a.id} className={`rounded-none px-4 py-3 ${a.read ? "bg-transparent" : "border border-accent bg-transparent"}`}>
              <p className="m-0 text-sm font-semibold text-card-foreground">{a.title}</p>
              <p className="m-0 mt-1 text-xs text-muted-foreground">{a.body}</p>
              <p className="m-0 mt-1 text-[11px] text-muted-foreground">{when(a.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
      {data?.email_enabled && applications.length > 0 && (
        <div className="mt-4 flex flex-col gap-1.5">
          {applications.map((a) => (
            <label key={a.id} className="flex items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={!!emailOn[a.id]} onChange={() => void toggle(a.id)} />
              Email these alerts to {a.organization_name}'s contact address
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

export default AlertsPanel;
