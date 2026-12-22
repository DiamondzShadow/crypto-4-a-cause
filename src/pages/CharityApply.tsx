import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Building2, User, MapPin, Wallet, FileText, CheckCircle2, Loader2, ShieldCheck, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { RouteStep } from "@/components/apply/RouteStep";
import { ConnectButton, useActiveAccount } from "thirdweb/react";
import { SITE_WALLETS, thirdwebClient, thirdwebConfigured, arbitrumChain } from "@/lib/c4c";
import SumsubKyb from "@/components/SumsubKyb";
import { ownershipMessage, verifyWallet } from "@/lib/verify";
import SitePage from "@/components/site/SitePage";
import { Folio } from "@/components/site/editorial";
import ApplicationReceived from "@/components/apply/ApplicationReceived";
import locksmith from "@/assets/photos/locksmith.webp";
import forms from "@/assets/photos/forms.webp";

const formSchema = z.object({
  organization_name: z.string().min(2, "Organization name is required").max(200),
  website: z.string().url("Please enter a valid URL").or(z.literal("")),
  category: z.enum(["education", "health", "environment", "humanitarian", "animals", "arts_culture", "community", "religious", "other"]),
  contact_name: z.string().min(2, "Contact name is required").max(100),
  contact_email: z.string().email("Please enter a valid email").max(255),
  contact_phone: z.string().max(30).optional(),
  address_line1: z.string().min(5, "Address is required").max(200),
  address_line2: z.string().max(200).optional(),
  city: z.string().min(2, "City is required").max(100),
  state_province: z.string().max(100).optional(),
  postal_code: z.string().min(2, "Postal code is required").max(20),
  country: z.string().min(2, "Country is required").max(100),
  preferred_fiat_currency: z.string().default("USD"),
  mission_statement: z.string().min(50, "Please provide at least 50 characters").max(2000),
  annual_budget: z.string().optional(),
  how_heard_about_us: z.string().max(500).optional(),
  tax_id: z.string().max(20).optional(),
  // How the organization is tax-exempt (step 2; server/src/charityRoutes.ts).
  route: z.enum(["irs_listed", "group_exemption", "church", "fiscal_sponsor"]).default("irs_listed"),
  gen: z.string().max(10).optional(),
  central_name: z.string().max(200).optional(),
  central_ein: z.string().max(20).optional(),
  sponsor_name: z.string().max(200).optional(),
  sponsor_ein: z.string().max(20).optional(),
  church_kind: z.enum(["church", "integrated_auxiliary", "convention"]).optional(),
  worship_address: z.string().max(300).optional(),
  service_schedule: z.string().max(500).optional(),
  affiliated_church: z.string().max(200).optional(),
}).superRefine((d, ctx) => {
  const ein = (v?: string) => /^\d{2}-?\d{7}$/.test((v ?? "").trim());
  const need = (path: string, ok: boolean, message: string) => { if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message }); };
  if (d.route === "group_exemption") {
    need("gen", /^\d{4}$/.test((d.gen ?? "").trim()), "The 4-digit group exemption number (GEN) from your denomination's IRS letter");
    need("central_name", !!d.central_name?.trim(), "Your denomination's name");
    need("central_ein", ein(d.central_ein), "Your denomination's EIN, like 12-3456789");
  }
  if (d.route === "fiscal_sponsor") {
    need("sponsor_name", !!d.sponsor_name?.trim(), "Your sponsor's name");
    need("sponsor_ein", ein(d.sponsor_ein), "Your sponsor's EIN, like 12-3456789");
  }
  if (d.route === "church") {
    need("church_kind", !!d.church_kind, "Say which of the three you are");
    if (d.church_kind === "integrated_auxiliary") need("affiliated_church", !!d.affiliated_church?.trim(), "Name the church you belong to");
    else if (d.church_kind) {
      need("worship_address", !!d.worship_address?.trim(), "Where services are held");
      need("service_schedule", !!d.service_schedule?.trim(), "When services are held");
    }
  }
  // US organizations give their EIN (a sponsored project gives its sponsor's instead); it's checked against the IRS list.
  if (d.route !== "fiscal_sponsor" && /^(us|usa|u\.s\.a?\.?|united states( of america)?|america)$/i.test(d.country.trim()) && !ein(d.tax_id)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax_id"], message: "US organizations: enter your EIN, like 12-3456789" });
  }
});

type FormData = z.infer<typeof formSchema>;

/** The route and its own details, as the server reads them. */
const routeInput = (d: FormData) => ({
  route: d.route,
  group_exemption: d.route === "group_exemption" ? { gen: d.gen ?? "", central_name: d.central_name ?? "", central_ein: d.central_ein ?? "" } : null,
  fiscal_sponsor: d.route === "fiscal_sponsor" ? { sponsor_name: d.sponsor_name ?? "", sponsor_ein: d.sponsor_ein ?? "" } : null,
  church: d.route === "church" ? { kind: d.church_kind!, worship_address: d.worship_address ?? null, service_schedule: d.service_schedule ?? null, affiliated_church: d.affiliated_church ?? null } : null,
});

/** Version of the Charity Listing Agreement the applicant accepts (docs/legal/charity-listing-agreement.md). */
export const AGREEMENT_VERSION = "2026-12-06";
const AGREEMENT_CHECKS = [
  "I am authorized to act for this organization and to accept the Charity Listing Agreement on its behalf.",
  "The information in this application, including registration and tax status, is true.",
  "I agree to the Terms of Use and the Charity Listing Agreement.",
];

const steps = [
  { id: 1, title: "Charity", icon: Building2 },
  { id: 2, title: "Tax status", icon: Landmark },
  { id: 3, title: "Contact", icon: User },
  { id: 4, title: "Address", icon: MapPin },
  { id: 5, title: "Wallet", icon: Wallet },
  { id: 6, title: "Mission", icon: FileText },
  { id: 7, title: "Agreement", icon: ShieldCheck },
];
const WALLET_STEP = 5;
const LAST_STEP = steps.length;

const categories = [
  { value: "education", label: "Education" },
  { value: "health", label: "Health & Medical" },
  { value: "environment", label: "Environment" },
  { value: "humanitarian", label: "Humanitarian Aid" },
  { value: "animals", label: "Animal Welfare" },
  { value: "arts_culture", label: "Arts & Culture" },
  { value: "community", label: "Community Development" },
  { value: "religious", label: "Religious" },
  { value: "other", label: "Other" },
];

const currencies = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
  { value: "CAD", label: "CAD - Canadian Dollar" },
  { value: "AUD", label: "AUD - Australian Dollar" },
];

const CharityApply = () => {
  const [currentStep, setCurrentStep] = useState(1);
  // Last step: the three confirmations of the Charity Listing Agreement.
  const [agreed, setAgreed] = useState([false, false, false]);
  const allAgreed = agreed.every(Boolean);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [walletNonce] = useState(() => crypto.randomUUID());
  const [walletSignature, setWalletSignature] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [walletPath, setWalletPath] = useState<"create" | "existing">("create");
  const account = useActiveAccount();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const signOwnership = async () => {
    if (!account) return;
    setSigning(true);
    try {
      const sig = await account.signMessage({ message: ownershipMessage(walletNonce) });
      setWalletSignature(sig);
      toast({ title: "Wallet ownership proven", description: "Signature captured." });
    } catch (e) {
      toast({
        title: "Signature failed",
        description: e instanceof Error ? e.message : "Could not sign.",
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  // Redirect to auth if not logged in
  useEffect(() => {
    if (!loading && !user) {
      toast({
        title: "Sign in required",
        description: "Please sign in to submit a charity application.",
      });
      navigate("/auth");
    }
  }, [user, loading, navigate, toast]);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      preferred_fiat_currency: "USD",
      route: "irs_listed",
      tax_id: "",
      website: "",
      contact_phone: "",
      address_line2: "",
      state_province: "",
      annual_budget: "",
      how_heard_about_us: "",
    },
  });

  const onSubmit = async (data: FormData) => {
    if (!user) return;
    if (!account || !walletSignature) {
      toast({
        title: "Verify your wallet",
        description: "Connect the payout wallet and sign to prove ownership.",
        variant: "destructive",
      });
      setCurrentStep(WALLET_STEP);
      return;
    }

    setIsSubmitting(true);
    try {
      if (!allAgreed) return;
      const inserted = await api.apply({
          agreement_version: AGREEMENT_VERSION,
          organization_name: data.organization_name,
          // Verification lives off-platform (Mongo wallet attestation + Sumsub KYB); the legacy
          // registration_number column is NOT NULL, so satisfy it with a non-PII placeholder.
          registration_number: "verified-via-kyb",
          website: data.website || null,
          category: data.category,
          contact_name: data.contact_name,
          contact_email: data.contact_email,
          contact_phone: data.contact_phone || null,
          address_line1: data.address_line1,
          address_line2: data.address_line2 || null,
          city: data.city,
          state_province: data.state_province || null,
          postal_code: data.postal_code,
          country: data.country,
          wallet_address: account.address,
          preferred_fiat_currency: data.preferred_fiat_currency,
          mission_statement: data.mission_statement,
          annual_budget: data.annual_budget || null,
          how_heard_about_us: data.how_heard_about_us || null,
          tax_id: data.tax_id?.trim() || null,
          ...routeInput(data),
        });

      setApplicationId(inserted.id);
      // Record the payout wallet's proof. If it doesn't go through, say so: the dashboard lets them sign again.
      try {
        await verifyWallet(inserted.id, walletNonce, walletSignature);
      } catch (e) {
        toast({
          title: "Your application is saved, but the wallet proof didn't go through",
          description: `${e instanceof Error ? e.message : String(e)} Sign again from your dashboard.`,
          variant: "destructive",
        });
      }

      setIsSubmitted(true);
      toast({
        title: "Application Submitted!",
        description: "Final step: verify your organization to complete onboarding.",
      });
    } catch (error: any) {
      console.error("Submission error:", error);
      toast({
        title: "Submission Failed",
        description: error.message || "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const nextStep = async () => {
    if (currentStep === WALLET_STEP && !walletSignature) {
      toast({
        title: "Prove wallet ownership",
        description: "Connect the payout wallet and sign before continuing.",
        variant: "destructive",
      });
      return;
    }
    const fieldsToValidate = getFieldsForStep(currentStep);
    const isValid = await form.trigger(fieldsToValidate as any);
    if (isValid && currentStep < LAST_STEP) {
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1);
  };

  const getFieldsForStep = (step: number): (keyof FormData)[] => {
    switch (step) {
      case 1: return ["organization_name", "category"];
      case 2: return ["route", "gen", "central_name", "central_ein", "sponsor_name", "sponsor_ein", "church_kind", "worship_address", "service_schedule", "affiliated_church"];
      case 3: return ["contact_name", "contact_email"];
      case 4: return ["address_line1", "city", "postal_code", "country", "tax_id"];
      case 5: return [];
      case 6: return ["mission_statement"];
      case 7: return [];
      default: return [];
    }
  };

  if (isSubmitted) {
    return (
      <SitePage>
        {applicationId ? <ApplicationReceived applicationId={applicationId} orgName={form.getValues("organization_name")} /> : null}
      </SitePage>
    );
  }

  const walletStep = currentStep === WALLET_STEP;
  return (
    <SitePage>
      <section className="grid md:grid-cols-[minmax(0,42%)_minmax(0,1fr)]">
        <figure className="relative m-0 h-[300px] md:sticky md:top-0 md:h-screen">
          <img
            src={walletStep ? locksmith : forms}
            alt={walletStep ? "A locksmith cutting a new brass key at his workbench" : "A man in reading glasses filling in paperwork at a desk"}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <figcaption className="absolute bottom-6 left-6 font-editorial text-[16px] italic text-white/90 md:left-10">
            {walletStep ? "A key cut for one door." : "Paperwork, done once."}
          </figcaption>
        </figure>
        <div className="px-6 pb-24 pt-12 md:px-[8%] md:pt-16">
          <Folio>For charities · Step {currentStep} of {steps.length}</Folio>
          {/* Steps, as a ruled contents line */}
          <ol className="m-0 mb-12 mt-4 grid list-none grid-cols-4 gap-x-4 border-t border-ed-ink p-0 sm:grid-cols-7">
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
          {currentStep === 1 && (
            <p className="m-0 -mt-4 mb-10 max-w-[560px] text-[17px] leading-[1.65] text-[#3A352F]">
              Seven short steps, about twenty minutes. Listing is free: the 2.5% platform fee is taken only when you claim a USDC or Bitcoin gift, and never on C4C.
            </p>
          )}

          {/* Form */}
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
          >
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                {/* Step 1: Organization Details */}
                {currentStep === 1 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">Your organization</h2>
                    <FormField
                      control={form.control}
                      name="organization_name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Organization Name *</FormLabel>
                          <FormControl>
                            <Input placeholder="Enter your charity's legal name" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <p className="border-l-2 border-ed-brand pl-4 text-[14px] text-muted-foreground">
                      No documents here: you'll verify your organization through our identity provider in the final step, and
                      they hold the paperwork. US organizations give their EIN on the address step, and we check it against the
                      IRS list of organizations eligible for tax-deductible gifts.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Category *</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select category" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {categories.map((cat) => (
                                  <SelectItem key={cat.value} value={cat.value}>
                                    {cat.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="website"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Website (Optional)</FormLabel>
                            <FormControl>
                              <Input placeholder="https://yourcharity.org" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                )}

                {/* Step 2: Tax status, the approval route */}
                {currentStep === 2 && <RouteStep form={form} />}

                {/* Step 3: Contact Information */}
                {currentStep === 3 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">Contact</h2>
                    <FormField
                      control={form.control}
                      name="contact_name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Person Name *</FormLabel>
                          <FormControl>
                            <Input placeholder="Full name of primary contact" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="contact_email"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Email Address *</FormLabel>
                            <FormControl>
                              <Input type="email" placeholder="contact@charity.org" {...field} />
                            </FormControl>
                            <p className="text-xs text-muted-foreground">
                              Use an address on your organization's own domain, not a personal Gmail or Outlook account, so this
                              account (and any wallet you create with it) stays with the organization if people change.
                            </p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="contact_phone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Phone Number (Optional)</FormLabel>
                            <FormControl>
                              <Input type="tel" placeholder="+1 (555) 123-4567" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                )}

                {/* Step 4: Address */}
                {currentStep === 4 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">Address</h2>
                    <FormField
                      control={form.control}
                      name="address_line1"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Address Line 1 *</FormLabel>
                          <FormControl>
                            <Input placeholder="Street address" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="address_line2"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Address Line 2 (Optional)</FormLabel>
                          <FormControl>
                            <Input placeholder="Suite, floor, building" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="city"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>City *</FormLabel>
                            <FormControl>
                              <Input placeholder="City" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="state_province"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>State/Province (Optional)</FormLabel>
                            <FormControl>
                              <Input placeholder="State or province" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="postal_code"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Postal Code *</FormLabel>
                            <FormControl>
                              <Input placeholder="ZIP or postal code" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="country"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Country *</FormLabel>
                            <FormControl>
                              <Input placeholder="Country" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="tax_id"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>EIN (required for US organizations, except projects with a fiscal sponsor)</FormLabel>
                          <FormControl>
                            <Input placeholder="12-3456789" {...field} />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">
                            We check it against the IRS list of organizations eligible for tax-deductible gifts (Publication 78). Outside
                            the US, leave it blank: our reviewer checks your country's charity register.
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                )}

                {/* Step 5: Crypto Details */}
                {currentStep === WALLET_STEP && (
                  <div className="space-y-6">
                    <h2 className="m-0 font-editorial text-[52px] leading-[0.98] tracking-[-0.02em] text-foreground md:text-[72px]">Your organization’s<br />wallet.</h2>
                    <p className="m-0 max-w-[560px] text-[18px] leading-[1.6] text-[#3A352F]">
                      Donations go straight to this wallet. It belongs to your organization: we never hold its keys and never hold your money. Gifts arrive on Arbitrum.
                    </p>
                    {!thirdwebConfigured ? (
                      <p className="m-0 text-[15px] text-ed-muted">Wallet setup is unavailable right now. Please try again shortly.</p>
                    ) : !account ? (
                      <div className="space-y-6">
                        <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">How do you want to start?</p>
                        <div role="radiogroup" aria-label="Payout wallet" className="border-t border-ed-line">
                          {([
                            ["create", "Create a new wallet here", "With your organization’s email, Google account or a passkey. Takes about a minute."],
                            ["existing", "Use a wallet you already have", "MetaMask, Coinbase Wallet, Rainbow or Rabby."],
                          ] as const).map(([k, title, sub]) => {
                            const on = walletPath === k;
                            return (
                              <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setWalletPath(k)} className="flex w-full items-baseline gap-4 border-b border-ed-line py-5 text-left">
                                <span className={`flex h-4 w-4 shrink-0 translate-y-0.5 items-center justify-center rounded-full border ${on ? "border-ed-brand bg-ed-brand" : "border-ed-ink"}`} aria-hidden="true">
                                  {on && <span className="h-1.5 w-1.5 rounded-full bg-ed-bg" />}
                                </span>
                                <span>
                                  <span className={`block font-editorial text-[30px] leading-tight ${on ? "text-ed-ink" : "text-[#3A352F]"}`}>{title}</span>
                                  <span className="mt-1 block text-[15px] text-ed-muted">{sub}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="m-0 font-editorial text-[22px] italic leading-[1.35] text-ed-brand">Then you sign one message to prove the wallet is yours. It’s free and moves no money.</p>
                        <ConnectButton
                          client={thirdwebClient}
                          chain={arbitrumChain}
                          chains={[arbitrumChain]}
                          wallets={walletPath === "create" ? SITE_WALLETS.slice(0, 1) : SITE_WALLETS.slice(1)}
                          connectButton={{
                            label: walletPath === "create" ? "Create the wallet  →" : "Connect your wallet  →",
                            style: { width: "100%", height: 60, borderRadius: 0, background: "#2E4F3F", color: "#fff", fontSize: 17, fontWeight: 500, justifyContent: "space-between", padding: "0 28px" },
                          }}
                        />
                        <p className="m-0 text-[14px] leading-[1.6] text-ed-muted">Use the organization’s email, not one person’s, so the wallet stays with the organization if someone leaves.</p>
                      </div>
                    ) : (
                      <div className="space-y-5 border-y border-ed-ink py-6">
                        <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Your payout wallet</p>
                        <p className="m-0 break-all font-mono text-[16px] text-foreground">{account.address}</p>
                        {walletSignature ? (
                          <p className="m-0 font-editorial text-[24px] italic text-ed-brand">Proven: the wallet is yours.</p>
                        ) : (
                          <>
                            <p className="m-0 font-editorial text-[22px] italic leading-[1.35] text-ed-brand">Now sign one message to prove it’s yours. It’s free and moves no money.</p>
                            <button type="button" onClick={signOwnership} disabled={signing} className="flex w-full items-center justify-between bg-ed-brand px-7 py-5 text-[17px] font-medium text-white hover:bg-[#24402F] disabled:opacity-60">
                              <span className="inline-flex items-center gap-2">{signing && <Loader2 className="h-4 w-4 animate-spin" />}{signing ? "Sign in your wallet…" : "Sign to prove it’s yours"}</span>
                              <span className="font-editorial text-[26px] italic" aria-hidden="true">→</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    <FormField
                      control={form.control}
                      name="preferred_fiat_currency"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Preferred payout currency</FormLabel>
                          <Select onValueChange={field.onChange} defaultValue={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select currency" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {currencies.map((currency) => (
                                <SelectItem key={currency.value} value={currency.value}>
                                  {currency.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground mt-1">
                            When you convert donations, this is your default payout currency.
                          </p>
                        </FormItem>
                      )}
                    />
                  </div>
                )}

                {/* Step 6: Mission */}
                {currentStep === 6 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">Mission and more</h2>
                    <FormField
                      control={form.control}
                      name="mission_statement"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Mission Statement *</FormLabel>
                          <FormControl>
                            <Textarea 
                              placeholder="Describe your organization's mission, goals, and the impact you're making..."
                              className="min-h-[150px]"
                              {...field} 
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="annual_budget"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Annual Budget (Optional)</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g., $100,000 - $500,000" {...field} />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="how_heard_about_us"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>How did you hear about C4C? (Optional)</FormLabel>
                          <FormControl>
                            <Textarea 
                              placeholder="Share how you discovered our platform..."
                              className="min-h-[80px]"
                              {...field} 
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                )}

                {/* Step 7: Charity Listing Agreement */}
                {currentStep === 7 && (
                  <div className="space-y-6">
                    <h2 className="font-editorial text-[48px] leading-[1] tracking-[-0.01em] text-foreground md:text-[60px]">Last step: the listing agreement</h2>
                    <p className="text-sm text-muted-foreground">
                      This is what your organization agrees to by listing on Crypto 4 a Cause. There is no charge to apply or be listed.
                    </p>
                    <div className="border-y border-ed-line py-6">
                      <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                        <li>You may show our name, mission, website and payout wallet to donors. We can remove the listing whenever you ask.</li>
                        <li>C4C gifts go straight to the wallet you proved. USDC gifts wait under that wallet until you claim them from your dashboard. Crypto 4 a Cause never holds them.</li>
                        <li>USDC gifts carry a 2.5% platform fee, shown to donors. You accept it each time you claim. C4C gifts carry none.</li>
                        <li>We issue donor acknowledgments where the law requires and use gifts for our charitable purposes.</li>
                        <li>We will complete business verification, including sanctions screening.</li>
                        <li>We won't issue or promote tokens tied to this listing.</li>
                      </ul>
                      <Link to="/legal/charities" target="_blank" className="mt-3 inline-block text-sm font-semibold text-primary">
                        Read the full Charity Listing Agreement
                      </Link>
                    </div>
                    <fieldset className="space-y-3">
                      <legend className="mb-2 text-sm font-semibold text-foreground">Please confirm</legend>
                      {AGREEMENT_CHECKS.map((text, i) => (
                        <label key={i} className="flex cursor-pointer items-start gap-3 border-b border-ed-line py-4 text-[15px] leading-relaxed">
                          <input
                            type="checkbox"
                            checked={agreed[i]}
                            onChange={() => setAgreed((a) => a.map((v, k) => (k === i ? !v : v)))}
                            className="mt-0.5 h-5 w-5 flex-none accent-[#2E4F3F]"
                          />
                          <span>{text}</span>
                        </label>
                      ))}
                    </fieldset>
                  </div>
                )}

                {/* Navigation Buttons */}
                <div className="flex justify-between border-t border-ed-ink pt-8">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={prevStep}
                    disabled={currentStep === 1}
                  >
                    Back
                  </Button>
                  {currentStep < LAST_STEP ? (
                    <Button type="button" onClick={nextStep}>
                      Continue
                    </Button>
                  ) : (
                    <Button type="submit" variant="hero" disabled={isSubmitting || !allAgreed}>
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Submitting...
                        </>
                      ) : (
                        "Submit the application"
                      )}
                    </Button>
                  )}
                </div>
              </form>
            </Form>
          </motion.div>
        </div>
      </section>
    </SitePage>
  );
};

export default CharityApply;
