import { DonorOnboardingData } from "@/pages/DonorOnboarding";

const categories = [
  { id: "humanitarian", label: "Humanitarian aid" },
  { id: "education", label: "Education" },
  { id: "healthcare", label: "Health" },
  { id: "environment", label: "Environment" },
  { id: "housing", label: "Housing" },
  { id: "community", label: "Community" },
  { id: "arts_culture", label: "Arts & culture" },
  { id: "international", label: "International" },
];

interface DonorInterestsStepProps {
  formData: DonorOnboardingData;
  updateFormData: (updates: Partial<DonorOnboardingData>) => void;
}

/** Causes as a ruled list of serif words; a chosen one is set in green with a check mark. */
const DonorInterestsStep = ({ formData, updateFormData }: DonorInterestsStepProps) => {
  const toggle = (id: string) => {
    const cur = formData.preferredCategories;
    updateFormData({ preferredCategories: cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id] });
  };

  return (
    <div>
      <div className="mb-8">
        <h2 className="m-0 font-editorial text-[36px] leading-[1.05] text-foreground">What do you care about?</h2>
        <p className="m-0 mt-2 text-[16px] text-ed-muted">Pick any. Charities in these causes come first when you give.</p>
      </div>
      <div role="group" aria-label="Causes" className="grid border-t border-ed-line sm:grid-cols-2 sm:gap-x-8">
        {categories.map((c) => {
          const on = formData.preferredCategories.includes(c.id);
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => toggle(c.id)}
              className="flex items-baseline justify-between border-b border-ed-line py-3.5 text-left">
              <span className={`font-editorial text-[26px] leading-tight ${on ? "text-ed-brand" : "text-ed-ink"}`}>{c.label}</span>
              <span className={`font-editorial text-[20px] ${on ? "text-ed-brand" : "text-ed-line"}`} aria-hidden="true">{on ? "✓" : "+"}</span>
            </button>
          );
        })}
      </div>
      <p className="m-0 mt-4 text-[14px] text-ed-muted">{formData.preferredCategories.length} of {categories.length} chosen</p>
    </div>
  );
};

export default DonorInterestsStep;
