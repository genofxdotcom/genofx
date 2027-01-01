import React, { Suspense, lazy, useEffect } from "react";

// A page chunk can disappear after a deploy while an old tab still references its hashed file, and the
// server answers with HTML. Reload once (guarded so a real outage cannot loop) instead of showing a crash.
const lazyPage = (load: () => Promise<any>) => lazy(() =>
  load().catch((err: unknown) => {
    const KEY = "genofx:chunk-reload";
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
      return new Promise(() => {}); // never resolves: the reload replaces the page
    }
    throw err;
  })
);
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { toast as sfxToast } from "sonner";
import { sfxInit, installSfxListeners, installToastSfx } from "@/lib/sfx";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import { AppLayout } from "@/components/layout/AppLayout";
import { ThemeProvider } from "@/components/ThemeProvider";
import { LayoutProvider } from "@/hooks/useLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { setWorkspaceId, getWorkspaceId } from "@/hooks/useWorkspaceId";
import { InsightFlareProvider } from "@/contexts/InsightFlareContext";
import { InsightFlareIdentity } from "@/components/InsightFlareIdentity";
import { PostHogIdentity } from "@/components/PostHogIdentity";
import { SupportChat } from "@/components/support/SupportChat";
import { DialogsProvider } from "@/components/dialogs/DialogsProvider";
import Auth from "@/pages/auth";
import AuthCallback from "@/pages/auth/AuthCallback";
import CliCallback from "@/pages/auth/CliCallback";
import CliDeviceAuth from "@/pages/auth/CliDeviceAuth";
import McpAuth from "@/pages/auth/McpAuth";
import NotFound from "@/pages/NotFound";
import PublicSharePage from "@/pages/PublicSharePage";
import PublicFrame from "@/pages/PublicFrame";
import { SyncEngineProvider } from "@/components/providers/SyncEngineProvider";
import { PageSkeleton } from "@/components/PageSkeleton";

// ── Top-level lazy-loaded pages (NEVER create inside JSX) ────────────────────
const Dashboard      = lazyPage(() => import("./pages/Dashboard"));
const HomePage       = lazyPage(() => import("./pages/HomePage"));
const StoragePage    = lazyPage(() => import("./pages/StoragePage"));
const SettingsPage   = lazyPage(() => import("./pages/SettingsPage"));
const FunctionsListPage = lazyPage(() => import("./pages/workers/WorkersPage"));
const WorkerDetailPage = lazyPage(() => import("./pages/workers/WorkerDetailPage"));
const WorkersPage    = lazyPage(() => import("./pages/WorkersPage"));
const PagesPage      = lazyPage(() => import("./pages/PagesPage"));
const DatabasePage   = lazyPage(() => import("./pages/DatabasePage"));
const HostingPage    = lazyPage(() => import("./pages/HostingPage"));
const MarketplacePage= lazyPage(() => import("./pages/MarketplacePage"));
const MarketplaceDetailPage = lazyPage(() => import("./pages/MarketplaceDetailPage"));
const HostingDetail  = lazyPage(() => import("./pages/HostingDetail"));
const HostingNewPage = lazyPage(() => import("./pages/HostingNewPage"));
const SecretsPage    = lazyPage(() => import("./pages/SecretsPage"));
const KvPage        = lazyPage(() => import("./pages/KvPage"));

const CheckoutPage   = lazyPage(() => import("@/components/settings/CheckoutPage").then(m => ({ default: m.CheckoutPage })));
const PolarCheckoutCallback = lazyPage(() => import("@/components/settings/PolarCheckoutCallback").then(m => ({ default: m.PolarCheckoutCallback })));

const queryClient = new QueryClient();

const RouteFallback = PageSkeleton;

// Restore saved accent color on app init
(function restoreAccentColor() {
  const hex = localStorage.getItem('genofx:accent-color');
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
    const r = parseInt(hex.slice(1,3),16)/255;
    const g = parseInt(hex.slice(3,5),16)/255;
    const b = parseInt(hex.slice(5,7),16)/255;
    const max=Math.max(r,g,b),min=Math.min(r,g,b);
    let h=0,s=0;
    const l=(max+min)/2;
    if(max!==min){const d=max-min;s=l>0.5?d/(2-max-min):d/(max+min);switch(max){case r:h=((g-b)/d+(g<b?6:0))/6;break;case g:h=((b-r)/d+2)/6;break;case b:h=((r-g)/d+4)/6;break;}}
    const hsl=`${Math.round(h*360)} ${Math.round(s*100)}% ${Math.round(l*100)}%`;
    ['--primary','--accent','--glow-purple','--ring','--sidebar-primary','--sidebar-ring'].forEach(v=>document.documentElement.style.setProperty(v,hsl));
  }
})();

const App = () => {
  useEffect(() => {
    if (!getWorkspaceId()) setWorkspaceId('1');
  }, []);

  // interface sounds: on by default in the dashboard (Settings > Appearance turns them off)
  useEffect(() => {
    sfxInit({ base: "/sfx", defaultOn: false });
    installSfxListeners();
    installToastSfx(sfxToast);
  }, []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <LayoutProvider>
            <TooltipProvider>
              <SyncEngineProvider>
                <InsightFlareProvider>
                  <InsightFlareIdentity />
                  <PostHogIdentity />
                  <SupportChat />
                  <DialogsProvider>
                  <Toaster />
                  <Sonner />
                  <BrowserRouter>
                  <Suspense fallback={<RouteFallback />}>
                    <Routes>
                      {/* Auth */}
                      <Route path="/auth">
                        <Route index element={<Navigate to="/auth/login" replace />} />
                        <Route path="signup"   element={<Auth mode="signup" />} />
                        <Route path="login"    element={<Auth mode="login" />} />
                        <Route path="cli"      element={<CliDeviceAuth />} />
                        <Route path="cli/callback" element={<CliCallback />} />
                        <Route path="mcp" element={<McpAuth />} />
                        <Route path="reset"    element={<Auth mode="reset" />} />
                        <Route path="verify"   element={<Auth mode="verify" />} />
                        <Route path="callback" element={<AuthCallback />} />
                      </Route>

                      {/* Public */}
                      <Route path="/share/:shareId"              element={<PublicSharePage />} />
                      <Route path="/public/:workspaceId/:frameId" element={<PublicFrame />} />

                      {/* Invite accept page */}
                      <Route path="/invite" element={<Navigate to="/" replace />} />

                      {/* Checkout (also inside main Suspense) */}
                      <Route path="/checkout" element={<CheckoutPage />} />
                      <Route path="/checkout/callback" element={<PolarCheckoutCallback />} />

                      {/* Main app */}
                      <Route element={<AppLayout />}>
                        <Route path="/"          element={<HomePage />} />
                        <Route path="/analytics" element={<Dashboard />} />
                        <Route path="/hosting"   element={<HostingPage />} />
                        <Route path="/marketplace" element={<MarketplacePage />} />
                        <Route path="/marketplace/:slug" element={<MarketplaceDetailPage />} />
                        <Route path="/hosting/new" element={<HostingNewPage />} />
                        <Route path="/hosting/:id" element={<HostingDetail />} />
                        <Route path="/functions" element={<FunctionsListPage />} />
                        <Route path="/functions/:id" element={<WorkerDetailPage />} />
                        <Route path="/workers" element={<WorkersPage />} />
                        <Route path="/pages"     element={<PagesPage />} />
                        <Route path="/pages/:id" element={<PagesPage />} />
                        <Route path="/database"  element={<DatabasePage />} />
                        <Route path="/database/:dbName"  element={<DatabasePage />} />
                        <Route path="/database/:dbName/:collection"  element={<DatabasePage />} />
                        <Route path="/files"     element={<StoragePage />} />
                        <Route path="/secrets"   element={<SecretsPage />} />
                        <Route path="/kv" element={<KvPage />} />
                        <Route path="/settings"  element={<SettingsPage />} />
                        <Route path="/profile"   element={<SettingsPage />} />
                        <Route path="*"          element={<NotFound />} />
                      </Route>

                      {/* The AI agent was removed: old links go home */}
                      <Route path="/chat/*" element={<Navigate to="/" replace />} />
                      <Route path="/workspace/*" element={<Navigate to="/" replace />} />
                      <Route path="/builder/*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </BrowserRouter>
                  </DialogsProvider>
                </InsightFlareProvider>
              </SyncEngineProvider>
            </TooltipProvider>
          </LayoutProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
