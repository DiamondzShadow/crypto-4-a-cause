import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Loader2, User, Heart, Wallet, Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import DonorAccountStep from "@/components/donor-onboarding/DonorAccountStep";
import DonorInterestsStep from "@/components/donor-onboarding/DonorInterestsStep";
import DonorWalletStep from "@/components/donor-onboarding/DonorWalletStep";
import DonorFirstDonationStep from "@/components/donor-onboarding/DonorFirstDonationStep";
import SitePage from "@/components/site/SitePage";
import { Folio } from "@/components/site/editorial";
import envelope from "@/assets/photos/envelope.webp";

const steps = [
  { id: 1, title: "Account", icon: User },
  { id: 2, title: "Interests", icon: Heart },
  { id: 3, title: "Wallet", icon: Wallet },
  { id: 4, title: "Donate", icon: Gift },
];

export interface DonorOnboardingData {
  displayName: string;
  email: string;
  password: string;
  preferredCategories: string[];
  walletAddress: string;
  /** A charity picked on the last step; its page opens when setup finishes. */
  firstCharityId?: string;
}

const DonorOnboarding = () => {
  const [currentStep, setCurrentStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [formData, setFormData] = useState<DonorOnboardingData>({
    displayName: "",
    email: "",
    password: "",
    preferredCategories: [],
    walletAddress: "",
  });

  useEffect(() => {
    if (!loading && user) {
      setIsAuthenticated(true);
      // Skip account step if already logged in
      if (currentStep === 1) {
        setCurrentStep(2);
      }
    }
  }, [user, loading, currentStep]);

  const updateFormData = (updates: Partial<DonorOnboardingData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
  };

  const handleAccountCreated = () => {
    setIsAuthenticated(true);
    setCurrentStep(2);
  };

  const handleNext = () => {
    if (currentStep < 4) {
      setCurrentStep(currentStep + 1);
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      // Don't go back to account step if already authenticated
      if (currentStep === 2 && isAuthenticated) {
        return;
      }
      setCurrentStep(currentStep - 1);
    }
  };

  const handleComplete = async () => {
    if (!user) {
      toast({ title: "Error", description: "Please sign in first", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    try {
      await api.createDonorProfile({
        display_name: formData.displayName || user.user_metadata?.contact_name,
        wallet_address: formData.walletAddress || undefined,
        preferred_categories: formData.preferredCategories,
      });

      toast({
        title: "Welcome to C4C!",
        description: "Your donor profile is set up. Start making a difference!",
      });
      navigate(formData.firstCharityId ? `/donate?charity=${encodeURIComponent(formData.firstCharityId)}` : "/donor-dashboard");
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to complete onboarding",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ed-bg">
        <Loader2 className="h-8 w-8 animate-spin text-ed-brand" />
      </div>
    );
  }

  return (
    <SitePage>
      <section className="grid md:min-h-[calc(100vh-100px)] md:grid-cols-[5fr_7fr]">
        <figure className="relative m-0 hidden md:block">
          <img src={envelope} alt="A woman sealing an envelope at her kitchen table" className="absolute inset-0 h-full w-full object-cover" />
          <figcaption className="absolute bottom-6 left-[13%] font-editorial text-[16px] italic text-white/90">Sealing a gift before school drop-off.</figcaption>
        </figure>
        <div className="px-6 py-14 md:px-[10%] md:py-20">
        <Folio>For donors</Folio>
        <h1 className="m-0 mt-4 font-editorial text-[52px] leading-[0.98] tracking-[-0.02em] md:text-[72px]">Set up your giving.</h1>
        {/* Steps, as a ruled contents line */}
        <ol className="m-0 mb-10 mt-10 grid list-none grid-cols-4 gap-x-4 border-t border-ed-ink p-0">
          {steps.map((step) => {
            const on = currentStep === step.id;
            const done = currentStep > step.id;
            return (
              <li key={step.id} className={`border-b-2 pb-3 pt-4 ${on ? "border-ed-ink" : "border-transparent"}`} aria-current={on ? "step" : undefined}>
                <span className={`block font-editorial text-[20px] italic ${on || done ? "text-ed-brand" : "text-ed-muted"}`}>{String(step.id).padStart(2, "0")}</span>
                <span className={`mt-1 block text-[11px] font-medium uppercase tracking-[0.14em] ${on ? "text-ed-ink" : "text-ed-muted"}`}>{step.title}</span>
              </li>
            );
          })}
        </ol>

        {/* Step Content */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-[560px]"
        >
          <div>
            <AnimatePresence mode="wait">
              {currentStep === 1 && !isAuthenticated && (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                >
                  <DonorAccountStep
                    formData={formData}
                    updateFormData={updateFormData}
                    onAccountCreated={handleAccountCreated}
                  />
                </motion.div>
              )}

              {currentStep === 2 && (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                >
                  <DonorInterestsStep
                    formData={formData}
                    updateFormData={updateFormData}
                  />
                </motion.div>
              )}

              {currentStep === 3 && (
                <motion.div
                  key="step3"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                >
                  <DonorWalletStep
                    formData={formData}
                    updateFormData={updateFormData}
                  />
                </motion.div>
              )}

              {currentStep === 4 && (
                <motion.div
                  key="step4"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                >
                  <DonorFirstDonationStep formData={formData} updateFormData={updateFormData} />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Navigation Buttons */}
            {currentStep > 1 && (
              <div className="mt-10 flex gap-4 border-t border-ed-ink pt-8">
                {!(currentStep === 2 && isAuthenticated) && (
                  <Button variant="outline" onClick={handleBack} className="flex-1">
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Back
                  </Button>
                )}
                {currentStep < 4 ? (
                  <Button variant="hero" onClick={handleNext} className="flex-1">
                    Next
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                ) : (
                  <Button
                    variant="hero"
                    onClick={handleComplete}
                    disabled={isSubmitting}
                    className="flex-1"
                  >
                    {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : formData.firstCharityId ? "Finish and give" : "Finish setup"}
                  </Button>
                )}
              </div>
            )}
          </div>
        </motion.div>
        </div>
      </section>
    </SitePage>
  );
};

export default DonorOnboarding;
