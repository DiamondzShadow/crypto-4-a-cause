import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Building2, User, MapPin, Wallet, FileText, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import SitePage from "@/components/site/SitePage";
import { PageHead, wrap } from "@/components/site/editorial";

const formSchema = z.object({
  organization_name: z.string().min(2, "Organization name is required").max(200),
  registration_number: z.string().min(1, "Registration number is required").max(100),
  tax_id: z.string().max(100).optional(),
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
  wallet_address: z.string().min(42, "Please enter a valid wallet address").max(100),
  preferred_fiat_currency: z.string().default("USD"),
  mission_statement: z.string().min(50, "Please provide at least 50 characters").max(2000),
  annual_budget: z.string().optional(),
  how_heard_about_us: z.string().max(500).optional(),
});

type FormData = z.infer<typeof formSchema>;

const steps = [
  { id: 1, title: "Organization", icon: Building2 },
  { id: 2, title: "Contact", icon: User },
  { id: 3, title: "Address", icon: MapPin },
  { id: 4, title: "Crypto", icon: Wallet },
  { id: 5, title: "Mission", icon: FileText },
];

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

const EditApplication = () => {
  const { id } = useParams<{ id: string }>();
  const [currentStep, setCurrentStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaved, setIsSaved] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState<string>("");
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      preferred_fiat_currency: "USD",
      website: "",
      tax_id: "",
      contact_phone: "",
      address_line2: "",
      state_province: "",
      annual_budget: "",
      how_heard_about_us: "",
    },
  });

  // Redirect to auth if not logged in
  useEffect(() => {
    if (!loading && !user) {
      navigate("/auth");
    }
  }, [user, loading, navigate]);

  // Fetch application data
  useEffect(() => {
    const fetchApplication = async () => {
      if (!user || !id) return;

      const { data, error } = await api.application(id).then(
        (data) => ({ data: data.user_id === user.id ? data : null, error: null }),
        (error) => ({ data: null, error }),
      );

      if (error || !data) {
        toast({
          title: "Error",
          description: "Application not found or you don't have access.",
          variant: "destructive",
        });
        navigate("/dashboard");
        return;
      }

      // Check if application can be edited
      if (data.status === "approved" || data.status === "rejected") {
        toast({
          title: "Cannot Edit",
          description: "This application has already been processed and cannot be edited.",
          variant: "destructive",
        });
        navigate("/dashboard");
        return;
      }

      setApplicationStatus(data.status);
      form.reset({
        organization_name: data.organization_name,
        registration_number: data.registration_number,
        tax_id: data.tax_id || "",
        website: data.website || "",
        category: data.category as any,
        contact_name: data.contact_name,
        contact_email: data.contact_email,
        contact_phone: data.contact_phone || "",
        address_line1: data.address_line1,
        address_line2: data.address_line2 || "",
        city: data.city,
        state_province: data.state_province || "",
        postal_code: data.postal_code,
        country: data.country,
        wallet_address: data.wallet_address,
        preferred_fiat_currency: data.preferred_fiat_currency || "USD",
        mission_statement: data.mission_statement,
        annual_budget: data.annual_budget || "",
        how_heard_about_us: data.how_heard_about_us || "",
      });
      setIsLoading(false);
    };

    if (user) {
      fetchApplication();
    }
  }, [user, id, navigate, toast, form]);

  const onSubmit = async (data: FormData) => {
    if (!user || !id) return;

    setIsSubmitting(true);
    try {
      await api.updateApplication(id, {
          organization_name: data.organization_name,
          registration_number: data.registration_number,
          tax_id: data.tax_id || null,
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
          wallet_address: data.wallet_address,
          preferred_fiat_currency: data.preferred_fiat_currency,
          mission_statement: data.mission_statement,
          annual_budget: data.annual_budget || null,
          how_heard_about_us: data.how_heard_about_us || null,
        });

      setIsSaved(true);
      toast({
        title: "Changes Saved!",
        description: "Your application has been updated successfully.",
      });
    } catch (error: any) {
      toast({
        title: "Update Failed",
        description: error.message || "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const nextStep = async () => {
    const fieldsToValidate = getFieldsForStep(currentStep);
    const isValid = await form.trigger(fieldsToValidate as any);
    if (isValid && currentStep < 5) {
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1);
  };

  const getFieldsForStep = (step: number): (keyof FormData)[] => {
    switch (step) {
      case 1: return ["organization_name", "registration_number", "category"];
      case 2: return ["contact_name", "contact_email"];
      case 3: return ["address_line1", "city", "postal_code", "country"];
      case 4: return ["wallet_address"];
      case 5: return ["mission_statement"];
      default: return [];
    }
  };

  if (loading || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ed-bg">
        <Loader2 className="h-8 w-8 animate-spin text-ed-brand" />
      </div>
    );
  }

  if (isSaved) {
    return (
      <SitePage>
        <PageHead folio="Your application" title="Changes saved." lede="Your application is updated. Review carries on from where it was.">
          <Link to="/dashboard" className="mt-8 inline-block text-[17px] font-medium text-ed-brand underline decoration-1 underline-offset-[5px]">Back to your dashboard →</Link>
        </PageHead>
      </SitePage>
    );
  }

  return (
    <SitePage>
      <PageHead
        folio="Your application"
        title="Edit your application."
        lede={<>Change any step and save. Status: <span className="font-editorial text-[20px] italic text-ed-brand">{applicationStatus.replace("_", " ")}</span></>}
      >
        <Link to="/dashboard" className="mt-6 inline-block text-[15px] text-ed-ink underline decoration-ed-line underline-offset-[5px]">← Back to your dashboard</Link>
      </PageHead>
      <div className={`${wrap} pb-24`}>
        <div className="max-w-[860px]">
          <ol className="m-0 mb-12 grid list-none grid-cols-3 gap-x-6 border-t border-ed-ink p-0 sm:grid-cols-5">
            {steps.map((step) => {
              const on = currentStep === step.id;
              return (
                <li key={step.id} className={`border-b-2 ${on ? "border-ed-ink" : "border-transparent"}`}>
                  <button type="button" onClick={() => setCurrentStep(step.id)} aria-current={on ? "step" : undefined} className="block w-full pb-3 pt-4 text-left">
                    <span className={`block font-editorial text-[20px] italic ${on ? "text-ed-brand" : "text-ed-muted"}`}>{String(step.id).padStart(2, "0")}</span>
                    <span className={`mt-1 block text-[11px] font-medium uppercase tracking-[0.14em] ${on ? "text-ed-ink" : "text-ed-muted"}`}>{step.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>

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
                    <h2 className="mb-8 font-editorial text-[40px] leading-[1.05] text-foreground">Your organization</h2>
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
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="registration_number"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Registration Number *</FormLabel>
                            <FormControl>
                              <Input placeholder="e.g., EIN, Charity Number" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="tax_id"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Tax ID (Optional)</FormLabel>
                            <FormControl>
                              <Input placeholder="Tax identification number" {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Category *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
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

                {/* Step 2: Contact Information */}
                {currentStep === 2 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[40px] leading-[1.05] text-foreground">Contact</h2>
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

                {/* Step 3: Address */}
                {currentStep === 3 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[40px] leading-[1.05] text-foreground">Address</h2>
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
                  </div>
                )}

                {/* Step 4: Crypto Details */}
                {currentStep === 4 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[40px] leading-[1.05] text-foreground">Crypto and payout</h2>
                    <FormField
                      control={form.control}
                      name="wallet_address"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Polygon Wallet Address *</FormLabel>
                          <FormControl>
                            <Input placeholder="0x..." {...field} />
                          </FormControl>
                          <FormMessage />
                          <p className="text-xs text-muted-foreground mt-1">
                            This is where you'll receive C4C token donations on the Polygon network.
                          </p>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="preferred_fiat_currency"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Preferred Fiat Currency</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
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

                {/* Step 5: Mission */}
                {currentStep === 5 && (
                  <div className="space-y-6">
                    <h2 className="mb-8 font-editorial text-[40px] leading-[1.05] text-foreground">Mission and more</h2>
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
                  {currentStep < 5 ? (
                    <Button type="button" onClick={nextStep}>
                      Continue
                    </Button>
                  ) : (
                    <Button type="submit" variant="hero" disabled={isSubmitting}>
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        "Save Changes"
                      )}
                    </Button>
                  )}
                </div>
              </form>
            </Form>
          </motion.div>
        </div>
      </div>
    </SitePage>
  );
};

export default EditApplication;
