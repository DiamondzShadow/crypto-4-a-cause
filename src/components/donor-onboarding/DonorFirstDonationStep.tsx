import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { DonorOnboardingData } from "@/pages/DonorOnboarding";

const LABELS: Record<string, string> = {
  education: "Education", health: "Health", healthcare: "Health", environment: "Environment", humanitarian: "Humanitarian",
  animals: "Animals", arts_culture: "Arts & Culture", community: "Community", religious: "Religious", other: "Other",
};

interface DonorFirstDonationStepProps {
  formData: DonorOnboardingData;
  updateFormData: (updates: Partial<DonorOnboardingData>) => void;
}

/** The approved charities (live from the API), causes the donor chose first. Picking one opens its page after setup. */
const DonorFirstDonationStep = ({ formData, updateFormData }: DonorFirstDonationStepProps) => {
  const { data, isLoading } = useQuery({ queryKey: ["charities-all"], queryFn: () => api.charities() });
  const want = new Set(formData.preferredCategories.map((c) => (c === "healthcare" ? "health" : c)));
  const list = (Array.isArray(data) ? data : []).slice().sort((a, b) => Number(want.has(b.category)) - Number(want.has(a.category))).slice(0, 6);

  return (
    <div>
      <div className="mb-8">
        <h2 className="m-0 font-editorial text-[36px] leading-[1.05] text-foreground">Your first gift</h2>
        <p className="m-0 mt-2 text-[16px] text-ed-muted">Pick a charity and we’ll open its page when you finish. Or skip, and give later.</p>
      </div>
      {isLoading ? (
        <p className="m-0 font-editorial text-[22px] italic text-ed-muted">Loading the charities…</p>
      ) : list.length === 0 ? (
        <p className="m-0 border-y border-ed-line py-6 font-editorial text-[24px]">The first charities are in review. You’ll be able to give as soon as they’re approved.</p>
      ) : (
        <div role="radiogroup" aria-label="Charity" className="border-t border-ed-line">
          {list.map((c) => {
            const on = formData.firstCharityId === c.id;
            return (
              <button key={c.id} type="button" role="radio" aria-checked={on}
                onClick={() => updateFormData({ firstCharityId: on ? undefined : c.id })}
                className="flex w-full items-baseline gap-4 border-b border-ed-line py-4 text-left">
                <span className={`flex h-4 w-4 shrink-0 translate-y-0.5 items-center justify-center rounded-full border ${on ? "border-ed-brand bg-ed-brand" : "border-ed-ink"}`} aria-hidden="true">
                  {on && <span className="h-1.5 w-1.5 rounded-full bg-ed-bg" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">{LABELS[c.category] ?? c.category}</span>
                  <span className={`mt-1 block font-editorial text-[26px] leading-tight ${on ? "text-ed-brand" : "text-ed-ink"}`}>{c.organization_name}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DonorFirstDonationStep;
