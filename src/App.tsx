import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Outlet, Navigate } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import Index from "./pages/Index";

// Lazy-load everything except the landing page so mobile visitors don't download thirdweb + all page code on first
// paint. The wallet provider wraps only the pages that use a wallet (one layout route, so it stays mounted, and the
// connection with it, while you move between them).
const ThirdwebProvider = lazy(() =>
  import("thirdweb/react").then((m) => ({ default: m.ThirdwebProvider })),
);
const WalletSessionBridge = lazy(() => import("@/components/WalletSessionBridge"));
const WalletPages = () => (
  <Suspense fallback={<div className="min-h-screen bg-ed-bg" />}>
    <ThirdwebProvider>
      <WalletSessionBridge />
      <Outlet />
    </ThirdwebProvider>
  </Suspense>
);
const Auth = lazy(() => import("./pages/Auth"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CharityWalletPage = lazy(() => import("./pages/CharityWalletPage"));
const CharityApply = lazy(() => import("./pages/CharityApply"));
const EditApplication = lazy(() => import("./pages/EditApplication"));
const DonorOnboarding = lazy(() => import("./pages/DonorOnboarding"));
const DonorDashboard = lazy(() => import("./pages/DonorDashboard"));
const Donate = lazy(() => import("./pages/Donate"));
const GivePrivately = lazy(() => import("./pages/GivePrivately"));
const Govern = lazy(() => import("./pages/Govern"));
const AdminDesk = lazy(() => import("./pages/admin/AdminDesk"));
const AdminFile = lazy(() => import("./pages/admin/AdminFile"));
const AdminCharities = lazy(() => import("./pages/admin/AdminLists").then((m) => ({ default: m.AdminCharities })));
const AdminGifts = lazy(() => import("./pages/admin/AdminLists").then((m) => ({ default: m.AdminGifts })));
const AdminBitcoin = lazy(() => import("./pages/admin/AdminLists").then((m) => ({ default: m.AdminBitcoin })));
const AdminWalletChanges = lazy(() => import("./pages/admin/AdminLists").then((m) => ({ default: m.AdminWalletChanges })));
const Lock = lazy(() => import("./pages/Lock"));
const VaultInvite = lazy(() => import("./pages/VaultInvite"));
const VaultMember = lazy(() => import("./pages/VaultMember"));
const Founders = lazy(() => import("./pages/Founders"));
const Legal = lazy(() => import("./pages/Legal"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const App = () => (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <AuthProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter>
              <Suspense fallback={null}>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/preview/onyx" element={<Navigate to="/" replace />} />
                  <Route element={<WalletPages />}>
                    <Route path="/auth" element={<Auth />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/dashboard/wallet" element={<CharityWalletPage />} />
                    <Route path="/admin/as/:id" element={<Dashboard />} />
                    <Route path="/admin/as/:id/wallet" element={<CharityWalletPage />} />
                    <Route path="/apply" element={<CharityApply />} />
                    <Route path="/donor-dashboard" element={<DonorDashboard />} />
                    <Route path="/donate" element={<Donate />} />
                    <Route path="/give-privately" element={<GivePrivately />} />
                    <Route path="/govern" element={<Govern />} />
                    <Route path="/lock" element={<Lock />} />
                    <Route path="/founders" element={<Founders />} />
                    <Route path="/vault-invite/:id" element={<VaultInvite />} />
                    <Route path="/vault/:id" element={<VaultMember />} />
                  </Route>
                  <Route path="/application/:id/edit" element={<EditApplication />} />
                  <Route path="/donor-onboarding" element={<DonorOnboarding />} />
                  <Route path="/admin" element={<AdminDesk />} />
                  <Route path="/admin/applications/:id" element={<AdminFile />} />
                  <Route path="/admin/charities" element={<AdminCharities />} />
                  <Route path="/admin/gifts" element={<AdminGifts />} />
                  <Route path="/admin/bitcoin" element={<AdminBitcoin />} />
                  <Route path="/admin/wallet-changes" element={<AdminWalletChanges />} />
                  <Route path="/legal" element={<Legal />} />
                  <Route path="/legal/:doc" element={<Legal />} />
                  {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
);

export default App;
