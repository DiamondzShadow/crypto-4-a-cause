// Apply step 2, "How is your organization tax-exempt?" (Figma "Approval routes · 1", node 109:7).
// One route per application; the server checks each route's details (server/src/charityRoutes.ts).
import { useEffect, useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { api, type Route } from "@/lib/api";
import { CHURCH_KIND_OPTIONS, ROUTE_OPTIONS } from "@/lib/routes";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyForm = UseFormReturn<any>;

function TextField({ form, name, label, placeholder }: { form: AnyForm; name: string; label: string; placeholder?: string }) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel className="text-[14px] font-normal text-ed-muted">{label}</FormLabel>
          <FormControl>
            <Input placeholder={placeholder} {...field} value={field.value ?? ""} className="rounded-none border-ed-line bg-[#FBFAF7]" />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** The fields a chosen route asks for, in the inset panel under its row. */
function RouteDetails({ form, route }: { form: AnyForm; route: Route }) {
  const kind = form.watch("church_kind");
  if (route === "irs_listed") return null;
  return (
    <div className="space-y-5 bg-ed-surface2 p-6 md:p-8">
      {route === "group_exemption" && (
        <>
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your denomination</p>
          <div className="grid gap-5 md:grid-cols-2">
            <TextField form={form} name="central_name" label="Denomination's name" placeholder="As on its IRS letter" />
            <TextField form={form} name="central_ein" label="Denomination's EIN" placeholder="12-3456789" />
          </div>
          <div className="max-w-[240px]"><TextField form={form} name="gen" label="Group exemption number (GEN)" placeholder="4 digits" /></div>
          <p className="m-0 max-w-[620px] text-[14px] leading-[1.45] text-ed-muted">
            After you apply, send the denomination's letter or directory page that lists your congregation. Our reviewer confirms it.
          </p>
        </>
      )}
      {route === "fiscal_sponsor" && (
        <>
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your sponsor</p>
          <div className="grid gap-5 md:grid-cols-2">
            <TextField form={form} name="sponsor_name" label="Sponsor's legal name" />
            <TextField form={form} name="sponsor_ein" label="Sponsor's EIN" placeholder="12-3456789" />
          </div>
          <p className="m-0 max-w-[620px] text-[14px] leading-[1.45] text-ed-muted">
            Gifts go to the wallet you prove in the wallet step, which must be your sponsor's. After you apply, send the signed sponsorship agreement; our reviewer confirms it with the sponsor.
          </p>
        </>
      )}
      {route === "church" && (
        <>
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">About your church</p>
          <FormField
            control={form.control}
            name="church_kind"
            render={({ field }) => (
              <FormItem>
                <div className="flex flex-wrap" role="radiogroup" aria-label="You are">
                  {CHURCH_KIND_OPTIONS.map((o) => {
                    const on = field.value === o.value;
                    return (
                      <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => field.onChange(o.value)}
                        className={`-ml-px border border-ed-ink px-4 py-2.5 text-[15px] font-medium first:ml-0 ${on ? "bg-ed-ink text-[#FBFAF7]" : "bg-transparent text-ed-ink hover:bg-ed-bg"}`}>
                        {o.label}
                      </button>
                    );
                  })}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          {kind === "integrated_auxiliary" ? (
            <TextField form={form} name="affiliated_church" label="The church you belong to" />
          ) : kind ? (
            <div className="grid gap-5 md:grid-cols-2">
              <TextField form={form} name="worship_address" label="Where services are held" placeholder="Street, city, state" />
              <TextField form={form} name="service_schedule" label="When services are held" placeholder="Sundays 10:00" />
            </div>
          ) : null}
          <p className="m-0 max-w-[620px] text-[14px] leading-[1.45] text-ed-muted">
            Next, Sumsub asks for your EIN letter, bylaws, statement of faith and proof of regular services. Sumsub keeps them; we only see the result.
          </p>
        </>
      )}
    </div>
  );
}

export function RouteStep({ form }: { form: AnyForm }) {
  const route: Route = form.watch("route") ?? "irs_listed";
  const [churchOpen, setChurchOpen] = useState<boolean | null>(null);
  useEffect(() => { api.applyOptions().then((o) => setChurchOpen(o.church_route_open)).catch(() => setChurchOpen(false)); }, []);
  const choose = (r: Route) => form.setValue("route", r, { shouldDirty: true, shouldValidate: false });
  return (
    <div>
      <h2 className="mb-4 font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">How is your organization tax-exempt?</h2>
      <p className="m-0 mb-10 max-w-[560px] text-[17px] leading-[1.6] text-[#3A352F]">
        Pick the one that fits. It decides what we check, and donors see it next to your name.
      </p>
      <p className="m-0 border-t border-ed-ink pb-1 pt-4 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Choose one</p>
      <div role="radiogroup" aria-label="How your organization is tax-exempt">
        {ROUTE_OPTIONS.map((o) => {
          const on = route === o.value;
          const closed = o.value === "church" && churchOpen === false;
          return (
            <div key={o.value} className="border-b border-ed-line">
              <div className="grid gap-3 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] md:gap-10">
                <div>
                  <div className="font-editorial text-[26px] leading-[1.15] tracking-[-0.01em] text-ed-ink">{o.title}</div>
                  <div className={`mt-1 font-editorial text-[15px] italic ${on ? "text-ed-brand" : "text-ed-muted"}`}>{on ? "Chosen" : closed ? "Opens after our legal review" : o.sub}</div>
                </div>
                <p className="m-0 text-[15px] leading-[1.5] text-[#3A352F]">{o.text}</p>
                <div className="md:text-right">
                  {on ? (
                    <span className="inline-block bg-ed-ink px-4 py-2.5 text-[15px] font-medium text-[#FBFAF7]">✓&nbsp; Chosen</span>
                  ) : closed ? (
                    <span className="text-[15px] text-ed-muted">Not open yet</span>
                  ) : (
                    <button type="button" role="radio" aria-checked={false} onClick={() => choose(o.value)} className="text-[15px] font-medium text-ed-brand hover:underline">
                      Choose →
                    </button>
                  )}
                </div>
              </div>
              {on && <RouteDetails form={form} route={o.value} />}
            </div>
          );
        })}
      </div>
      <p className="m-0 mt-6 max-w-[620px] text-[14px] leading-[1.45] text-ed-muted">
        Outside the United States? Choose the first one: our reviewer checks your country's charity register instead. Not sure which fits? Choose the closest one and our reviewer tells you before anything is listed.
      </p>
    </div>
  );
}
