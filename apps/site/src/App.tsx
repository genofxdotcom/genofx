import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";
import { PageFrame } from "@/components/PageFrame";
import { HelmetProvider } from "react-helmet-async";
import { SmoothScroll } from "@/components/SmoothScroll";
import { AnnouncementProvider } from "@/contexts/AnnouncementContext";
import { InsightFlareProvider } from "@/contexts/InsightFlareContext";
import { InsightFlareIdentity } from "@/components/InsightFlareIdentity";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import Blog from "./pages/Blog";
import BlogPost from "./pages/BlogPost";
import Changelog from "./pages/Changelog";
import Docs, { DocsArticle } from "./pages/Docs";
import Pricing from "./pages/Pricing";
import About from "./pages/About";
import Unsubscribe from "./pages/Unsubscribe";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import RefundPolicy from "./pages/RefundPolicy";
import Cookies from "./pages/Cookies";
import Security from "./pages/Security";
import CommunityFeedPublic from "./pages/community/CommunityFeedPublic";
import CommunityPostPublic from "./pages/community/CommunityPostPublic";
import CommunityProfilePublic from "./pages/community/CommunityProfilePublic";
import Cli from "./pages/Cli";
import Mcp from "./pages/Mcp";

import { useEffect } from "react";
import { recordEvent } from "@/lib/analytics";

const queryClient = new QueryClient();


const App = () => {
  useEffect(() => {
    recordEvent("pageView", { path: window.location.pathname });
  }, []);

  // Subdomain detection — render different default route based on hostname
  // docs.genofx.com → shows Docs content at /
  // blog.genofx.com → shows Blog content at /
  // genofx.com → normal homepage
  const hostname = window.location.hostname;
  const isDocsDomain = hostname === 'docs.genofx.com';
  const isBlogDomain = hostname === 'blog.genofx.com';

  return (
    <QueryClientProvider client={queryClient}>
      <HelmetProvider>
      <SmoothScroll>
        <InsightFlareProvider>
          <InsightFlareIdentity />
          <BrowserRouter>
                        <AnnouncementProvider>
              <TooltipProvider>
                <Toaster />
                <Sonner />
                <PageFrame>
                <Routes>
              {/* Subdomain-aware root route */}
              <Route path="/" element={
                isDocsDomain ? <Docs /> :
                isBlogDomain ? <Blog /> :
                <Index />
              } />
              <Route path="/blog" element={<Blog />} />
              <Route path="/blog/:slug" element={<BlogPost />} />
              <Route path="/changelog" element={<Changelog />} />
              <Route path="/docs" element={<Docs />} />
              <Route path="/docs/:slug" element={<DocsArticle />} />
              {/* Subdomain slug routes: docs.genofx.com/:slug → DocsArticle */}
              {isDocsDomain && <Route path="/:slug" element={<DocsArticle />} />}
              {isBlogDomain && <Route path="/:slug" element={<BlogPost />} />}
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/about" element={<About />} />
              <Route path="/community" element={<CommunityFeedPublic />} />
              <Route path="/community/post/:id" element={<CommunityPostPublic />} />
              <Route path="/community/@:handle" element={<CommunityProfilePublic />} />
              <Route path="/u/:handle" element={<CommunityProfilePublic />} />
              <Route path="/unsubscribe" element={<Unsubscribe />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/refund-policy" element={<RefundPolicy />} />
              <Route path="/cookies" element={<Cookies />} />
              <Route path="/security" element={<Security />} />

              {/* Cloud OS v3 new pages */}

              {/* New CLI and MCP pages */}
              <Route path="/cli" element={<Cli />} />
              <Route path="/mcp" element={<Mcp />} />

              {/* 301 redirects for removed old-system routes */}
              <Route path="/appstore" element={<Navigate to="/docs/software-pool" replace />} />
              <Route path="/appstore/:slug" element={<Navigate to="/cosmos" replace />} />
              <Route path="/apps/:appId" element={<Navigate to="/cosmos" replace />} />
              <Route path="/enterprise" element={<Navigate to="/" replace />} />
              <Route path="/startups" element={<Navigate to="/" replace />} />
              <Route path="/teams" element={<Navigate to="/" replace />} />
              <Route path="/connect" element={<Navigate to="/about" replace />} />
              <Route path="/contact" element={<Navigate to="/about" replace />} />

              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
                </PageFrame>
          </TooltipProvider>
        </AnnouncementProvider>
      </BrowserRouter>
        </InsightFlareProvider>
      </SmoothScroll>
      </HelmetProvider>
    </QueryClientProvider>
  );
};

export default App;
