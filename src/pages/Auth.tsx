import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { z } from "zod";
import { Eye, EyeOff, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { allowWalletAutoSign, useAuth, walletAutoSignOff } from "@/hooks/useAuth";
import SitePage from "@/components/site/SitePage";
import { Folio } from "@/components/site/editorial";
import coats from "@/assets/photos/coats.webp";
import { ConnectButton, useActiveAccount } from "thirdweb/react";
import { SITE_WALLETS, arbitrumChain, thirdwebClient, thirdwebConfigured } from "@/lib/c4c";

const bar = { width: "100%", height: 60, borderRadius: 0, background: "#2E4F3F", color: "#fff", fontSize: 17, fontWeight: 500, justifyContent: "space-between", padding: "0 28px" } as const;

/** Sign in with thirdweb: connect (email, Google, passkey or a wallet), then sign one message. In-app wallets sign silently. */
function WalletSignIn({ link = false }: { link?: boolean }) {
  const account = useActiveAccount();
  const { user, walletAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const tried = useRef<string | null>(null);
  // After a sign-out, a wallet thirdweb reconnects by itself must not sign straight back in: wait for a choice.
  const [chosen, setChosen] = useState(0);
  const linked = !!account && !!user?.wallets.includes(account.address.toLowerCase());
  const go = async () => {
    if (!account) return;
    tried.current = account.address;
    setBusy(true); setErr("");
    const { error } = await walletAuth(account, link);
    setBusy(false);
    if (error) setErr(/reject|denied|cancel/i.test(error.message) ? "You closed the signature request. Sign to continue." : error.message);
  };
  // Sign automatically once per connected wallet: for in-app wallets there's nothing to click.
  useEffect(() => {
    if (account && tried.current !== account.address && (link ? !linked : !user) && !walletAutoSignOff()) void go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.address, user?.id, chosen]);
  if (!thirdwebConfigured) return <p className="m-0 text-[15px] text-ed-muted">Wallet sign-in is unavailable right now. Use your email and password below.</p>;
  return (
    <div className="space-y-4">
      <ConnectButton client={thirdwebClient} chain={arbitrumChain} chains={[arbitrumChain]} wallets={SITE_WALLETS} theme="light"
        onConnect={() => { allowWalletAutoSign(); tried.current = null; setChosen((n) => n + 1); }}
        connectModal={{ title: "Sign in to Crypto 4 A Cause", size: "compact" }}
        connectButton={{ label: link ? "Connect the wallet to link  →" : "Sign in with email, Google or a wallet  →", style: bar }}
        detailsButton={{ style: { width: "100%", borderRadius: 0 } }} />
      {account && !linked && (link || !user) && (
        <div className="border-l-2 border-ed-brand pl-4 text-[15px] leading-[1.6] text-[#3A352F]">
          {busy ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Confirming it’s you…</span> : (
            <>
              {err ? <span className="block text-destructive">{err}</span> : <span className="block">One signature proves the wallet is yours. It’s free and sends nothing.</span>}
              <button type="button" onClick={() => void go()} className="mt-2 text-[15px] font-medium text-ed-brand underline underline-offset-4">{link ? "Sign to link this wallet →" : "Sign to continue →"}</button>
            </>
          )}
        </div>
      )}
      {link && linked && <p className="m-0 font-editorial text-[20px] italic text-ed-brand">Linked. This wallet now signs in to this account.</p>}
    </div>
  );
}

const signInSchema = z.object({
  email: z.string().trim().email("Please enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const signUpSchema = z
  .object({
    contactName: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
    email: z.string().trim().email("Please enter a valid email"),
    password: z.string().min(6, "Password must be at least 6 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

type SignInFormData = z.infer<typeof signInSchema>;
type SignUpFormData = z.infer<typeof signUpSchema>;

type FieldErrors<T extends Record<string, unknown>> = Partial<Record<keyof T, string>>;

const toFieldErrors = <T extends Record<string, unknown>>(error: z.ZodError<T>): FieldErrors<T> => {
  const out: Partial<Record<keyof T, string>> = {};
  for (const issue of error.issues) {
    const key = issue.path?.[0] as keyof T | undefined;
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
};

const Auth = () => {
  const [isSignUp, setIsSignUp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [signInValues, setSignInValues] = useState<SignInFormData>({ email: "", password: "" });
  const [signUpValues, setSignUpValues] = useState<SignUpFormData>({
    contactName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const [signInErrors, setSignInErrors] = useState<FieldErrors<SignInFormData>>({});
  const [signUpErrors, setSignUpErrors] = useState<FieldErrors<SignUpFormData>>({});

  const { user, loading, signIn, signUp, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const isFormDisabled = useMemo(() => loading || isSubmitting, [loading, isSubmitting]);

  // After signing in on this page, go to the account's home (review desk, charity or donor dashboard). Someone who
  // arrives already signed in sees their account here instead of being sent away.
  const wasSignedOut = useRef<boolean | null>(null);
  useEffect(() => {
    if (loading) return;
    if (wasSignedOut.current === null) { wasSignedOut.current = !user; return; }
    if (user && wasSignedOut.current) {
      wasSignedOut.current = false;
      // A page that sent the visitor here to sign in (e.g. a vault invite) gets them back; only same-site paths.
      const back = sessionStorage.getItem("c4c:return-to");
      sessionStorage.removeItem("c4c:return-to");
      if (back && back.startsWith("/") && !back.startsWith("//")) navigate(back);
      else if (user.home) navigate(user.home);
    }
    if (!user) wasSignedOut.current = true;
  }, [user, loading, navigate]);

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignInErrors({});

    const parsed = signInSchema.safeParse(signInValues);
    if (!parsed.success) {
      setSignInErrors(toFieldErrors(parsed.error));
      return;
    }

    setIsSubmitting(true);
    const { error } = await signIn(parsed.data.email, parsed.data.password);
    setIsSubmitting(false);

    if (error) {
      let message = "An error occurred during sign in.";
      if (error.message.includes("Invalid login credentials")) {
        message = "Invalid email or password. Please try again.";
      } else if (error.message.includes("Email not confirmed")) {
        message = "Please confirm your email before signing in.";
      }
      toast({ title: "Sign-in failed", description: message, variant: "destructive" });
      return;
    }

    toast({ title: "Welcome back!", description: "You've signed in successfully." });
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignUpErrors({});

    const parsed = signUpSchema.safeParse(signUpValues);
    if (!parsed.success) {
      setSignUpErrors(toFieldErrors(parsed.error));
      return;
    }

    setIsSubmitting(true);
    const { error } = await signUp(parsed.data.email, parsed.data.password, parsed.data.contactName);
    setIsSubmitting(false);

    if (error) {
      let message = "An error occurred during sign up.";
      if (error.message.includes("User already registered")) {
        message = "An account with this email already exists. Try signing in instead.";
      }
      toast({ title: "Sign Up Failed", description: message, variant: "destructive" });
      return;
    }

    toast({ title: "Account created", description: "You're signed in. List your charity or give to one." });

    setIsSignUp(false);
    setShowPassword(false);
    setSignUpValues({ contactName: "", email: "", password: "", confirmPassword: "" });
    setSignUpErrors({});
  };

  const toggleMode = () => {
    setIsSignUp((v) => !v);
    setShowPassword(false);
    setIsSubmitting(false);
    setSignInValues({ email: "", password: "" });
    setSignUpValues({ contactName: "", email: "", password: "", confirmPassword: "" });
    setSignInErrors({});
    setSignUpErrors({});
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
      <section className="grid md:min-h-[calc(100vh-100px)] md:grid-cols-2">
        <figure className="relative m-0 hidden md:block">
          <img src={coats} alt="Coats, a tote bag and a ring of keys on wooden pegs by a front door" className="absolute inset-0 h-full w-full object-cover" />
          <figcaption className="absolute bottom-6 left-[13%] font-editorial text-[16px] italic text-white/90">Back from the food bank.</figcaption>
        </figure>
        <div className="flex items-center px-6 py-14 md:px-[13%] md:py-20">
          <div className="w-full max-w-[440px]">
            {user ? (
              <>
                <Folio>Your account</Folio>
                <h1 className="m-0 mt-4 font-editorial text-[52px] leading-[0.98] tracking-[-0.02em] md:text-[72px]">You’re signed in.</h1>
                <p className="m-0 mt-4 break-all text-[16px] text-[#3A352F]">{user.email ?? user.wallets[0]}</p>
                <div className="mt-8 border-t border-ed-ink">
                  {user.home ? (
                    <Link to={user.home} className="block border-b border-ed-line py-4 font-editorial text-[26px] text-ed-ink no-underline hover:text-ed-brand">
                      {user.home === "/admin" ? "Go to the review desk" : "Go to your dashboard"} →
                    </Link>
                  ) : (
                    <>
                      <Link to="/apply" className="block border-b border-ed-line py-4 font-editorial text-[26px] text-ed-ink no-underline hover:text-ed-brand">List a charity →</Link>
                      <Link to="/donate" className="block border-b border-ed-line py-4 font-editorial text-[26px] text-ed-ink no-underline hover:text-ed-brand">Give to a charity →</Link>
                    </>
                  )}
                </div>
                {user.wallets.length === 0 ? (
                  <div className="mt-10">
                    <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Sign in with a wallet next time</p>
                    <p className="m-0 mb-4 mt-2 text-[15px] leading-[1.6] text-ed-muted">Link a thirdweb wallet (email, Google, passkey or your own) and it will sign in to this account.</p>
                    <WalletSignIn link />
                  </div>
                ) : (
                  <p className="m-0 mt-8 break-all text-[14px] text-ed-muted">Signs in with {user.wallets.join(", ")}</p>
                )}
                <button type="button" onClick={() => void signOut()} className="mt-8 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-ink underline underline-offset-[6px]">Sign out</button>
              </>
            ) : (
            <>
            <Folio>Sign in</Folio>
            <h1 className="m-0 mt-4 font-editorial text-[52px] leading-[0.98] tracking-[-0.02em] md:text-[72px]">Welcome.</h1>
            <p className="m-0 mt-4 mb-8 text-[17px] leading-[1.6] text-[#3A352F]">
              Sign in with your email, Google, a passkey or a wallet. New here? The same button makes your account.
            </p>
            <WalletSignIn />

            <details className="mt-10 border-t border-ed-line pt-5" open={isSignUp || undefined}>
              <summary className="cursor-pointer list-none text-[15px] text-ed-ink underline decoration-ed-line underline-offset-4">Or use an email and password</summary>
              <div className="mt-6">
            {isSignUp ? (
              <form onSubmit={handleSignUpSubmit} className="space-y-7" noValidate>
                <div className="space-y-2">
                  <label htmlFor="signup-name" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Full Name
                  </label>
                  <Input
                    id="signup-name"
                    placeholder="Your full name"
                    autoComplete="name"
                    value={signUpValues.contactName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSignUpValues((s) => ({ ...s, contactName: v }));
                      if (signUpErrors.contactName) setSignUpErrors((p) => ({ ...p, contactName: undefined }));
                    }}
                    disabled={isFormDisabled}
                  />
                  {signUpErrors.contactName ? (
                    <p className="text-sm font-medium text-destructive">{signUpErrors.contactName}</p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <label htmlFor="signup-email" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Email
                  </label>
                  <Input
                    id="signup-email"
                    type="email"
                    inputMode="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    value={signUpValues.email}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSignUpValues((s) => ({ ...s, email: v }));
                      if (signUpErrors.email) setSignUpErrors((p) => ({ ...p, email: undefined }));
                    }}
                    disabled={isFormDisabled}
                  />
                  {signUpErrors.email ? <p className="text-sm font-medium text-destructive">{signUpErrors.email}</p> : null}
                </div>

                <div className="space-y-2">
                  <label htmlFor="signup-password" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Password
                  </label>
                  <div className="relative">
                    <Input
                      id="signup-password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Create a password"
                      autoComplete="new-password"
                      value={signUpValues.password}
                      onChange={(e) => {
                        const v = e.target.value;
                        setSignUpValues((s) => ({ ...s, password: v }));
                        if (signUpErrors.password) setSignUpErrors((p) => ({ ...p, password: undefined }));
                      }}
                      disabled={isFormDisabled}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {signUpErrors.password ? (
                    <p className="text-sm font-medium text-destructive">{signUpErrors.password}</p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <label htmlFor="signup-confirm" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Confirm Password
                  </label>
                  <Input
                    id="signup-confirm"
                    type="password"
                    placeholder="Confirm your password"
                    autoComplete="new-password"
                    value={signUpValues.confirmPassword}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSignUpValues((s) => ({ ...s, confirmPassword: v }));
                      if (signUpErrors.confirmPassword)
                        setSignUpErrors((p) => ({ ...p, confirmPassword: undefined }));
                    }}
                    disabled={isFormDisabled}
                  />
                  {signUpErrors.confirmPassword ? (
                    <p className="text-sm font-medium text-destructive">{signUpErrors.confirmPassword}</p>
                  ) : null}
                </div>

                <Button type="submit" variant="hero" className="mt-4 h-14 w-full" disabled={isFormDisabled}>
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create account"}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleSignInSubmit} className="space-y-7" noValidate>
                <div className="space-y-2">
                  <label htmlFor="signin-email" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Email
                  </label>
                  <Input
                    id="signin-email"
                    type="email"
                    inputMode="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    value={signInValues.email}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSignInValues((s) => ({ ...s, email: v }));
                      if (signInErrors.email) setSignInErrors((p) => ({ ...p, email: undefined }));
                    }}
                    disabled={isFormDisabled}
                  />
                  {signInErrors.email ? <p className="text-sm font-medium text-destructive">{signInErrors.email}</p> : null}
                </div>

                <div className="space-y-2">
                  <label htmlFor="signin-password" className="text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-ed-muted">
                    Password
                  </label>
                  <div className="relative">
                    <Input
                      id="signin-password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      value={signInValues.password}
                      onChange={(e) => {
                        const v = e.target.value;
                        setSignInValues((s) => ({ ...s, password: v }));
                        if (signInErrors.password) setSignInErrors((p) => ({ ...p, password: undefined }));
                      }}
                      disabled={isFormDisabled}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-0 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {signInErrors.password ? (
                    <p className="text-sm font-medium text-destructive">{signInErrors.password}</p>
                  ) : null}
                </div>

                <Button type="submit" variant="hero" className="mt-4 h-14 w-full" disabled={isFormDisabled}>
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Sign in"}
                </Button>
              </form>
            )}

            <div className="mt-8 border-t border-ed-line pt-5">
              <button onClick={toggleMode} className="text-[16px] text-ed-ink underline decoration-ed-line underline-offset-[5px] hover:decoration-ed-ink">
                {isSignUp ? "Already have an account? Sign in" : "New here? Create an account"}
              </button>
            </div>
              </div>
            </details>
            </>
            )}
          </div>
        </div>
      </section>
    </SitePage>
  );
};

export default Auth;

