/**
 * PreRegistrationWaitlist
 *
 * Shown on the homepage when `launchEnabled === false` (maintenance / coming-soon mode).
 * Collects email only, verifies with Cloudflare Turnstile, then calls
 * POST /api/newsletter/subscribe on genofx-service.
 *
 * Turnstile siteKey is read from import.meta.env.VITE_TURNSTILE_SITE_KEY.
 * If that env var is missing we skip the Turnstile widget (dev fallback).
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { AlertCircleIcon as AlertCircle, ArrowRight01Icon as ArrowRight, Loading03Icon as Loader2, Mail01Icon as Mail } from '@hugeicons/core-free-icons';
import { useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

// Extend Window to include Turnstile globals injected by the CDN script
declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, options: Record<string, any>) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

import { getBackendUrl } from "@/lib/getBackendUrl";
import { useTurnstileWidget } from "@/hooks/useTurnstileWidget";

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";

export const PreRegistrationWaitlist = () => {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const {
    token: turnstileToken,
    reset: resetTurnstile,
    shouldUseTurnstile,
    requiresToken,
  } = useTurnstileWidget({
    siteKey: TURNSTILE_SITE_KEY,
    containerRef: turnstileContainerRef,
    theme: "dark",
    size: "flexible",
  });

  const resetTurnstileGuard = useCallback(() => {
    resetTurnstile();
  }, [resetTurnstile]);

  const validateEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim() || !validateEmail(email)) {
      setStatus("error");
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    // Require Turnstile token only when the widget is active (not localhost, not missing key)
    if (requiresToken && !turnstileToken) {
      setStatus("error");
      setErrorMessage("Please complete the security check.");
      return;
    }

    setStatus("loading");

    try {
      const body: Record<string, string> = {
        email: email.trim(),
        source: "pre-registration-waitlist",
      };

      if (turnstileToken) {
        body.turnstileToken = turnstileToken;
      }

      const endpoint = `${getBackendUrl()}/api/newsletter/subscribe`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        setStatus("success");
        setEmail("");
        resetTurnstileGuard();
      } else {
        const data = await res.json().catch(() => ({}));
        console.error('[Waitlist] API error response:', { status: res.status, statusText: res.statusText, data });
        const alreadySubscribed =
          res.status === 409 ||
          (data.error && String(data.error).toLowerCase().includes("already"));

        if (alreadySubscribed) {
          setStatus("success"); // treat as success UX-wise
        } else {
          setStatus("error");
          setErrorMessage(data.error || "Something went wrong. Please try again.");
          resetTurnstileGuard();
        }
      }
    } catch (err) {
      console.error("[Waitlist] submit error:", err);
      setStatus("error");
      setErrorMessage("Network error. Please check your connection and try again.");
      resetTurnstileGuard();
    }
  };

  if (status === "success") {
    return (
      <section className="py-8 md:py-16 lg:py-24 px-3 md:px-4 overflow-hidden">
        <div className="container mx-auto max-w-sm md:max-w-lg text-center">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4 }}
            className="bg-card border border-accent/20 rounded-xl md:rounded-2xl p-4 md:p-6 lg:p-10"
          >
            <CheckCircle className="w-12 md:w-14 h-12 md:h-14 text-green-400 mx-auto mb-3 md:mb-4" />
            <h2 className="text-lg sm:text-xl md:text-2xl font-display font-semibold mb-2 md:mb-3">You're on the list!</h2>
            <p className="text-xs sm:text-sm md:text-base text-muted-foreground leading-relaxed">
              Thanks for joining the GenofX waitlist. We'll notify you as soon as we launch — we're almost there.
            </p>
          </motion.div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-8 md:py-16 lg:py-24 px-3 md:px-4 overflow-hidden">
      <div className="container mx-auto max-w-sm md:max-w-lg">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="bg-card border border-accent/20 rounded-xl md:rounded-2xl p-4 md:p-6 lg:p-10 shadow-xl"
        >
          {/* Header */}
          <div className="text-center mb-5 md:mb-6 lg:mb-8">
            <span className="inline-block px-2 md:px-3 py-1 rounded-full bg-accent/10 text-accent text-xs font-medium mb-2 md:mb-4 uppercase ">
              Early Access
            </span>
            <h2 className="text-lg sm:text-xl md:text-2xl lg:text-3xl font-display font-semibold mb-2 md:mb-3">
              Join the Waitlist
            </h2>
            <p className="text-xs sm:text-sm md:text-base text-muted-foreground leading-relaxed">
              GenofX is launching soon. Be the first to know — reserve your spot now.
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-3 md:space-y-4">
            {/* Email */}
            <div className="relative">
              <HugeiconsIcon icon={Mail} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"  />
              <Input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (status === "error") setStatus("idle"); }}
                className="pl-10 bg-muted/50 border-border focus:border-accent"
                disabled={status === "loading"}
              />
            </div>

            {/* Turnstile widget (only shown in production with siteKey configured) */}
            {shouldUseTurnstile && (
              <div className="flex justify-center">
                <div ref={turnstileContainerRef} className="min-h-[65px]" />
              </div>
            )}

            {/* Error message */}
            <AnimatePresence>
              {status === "error" && errorMessage && (
                <motion.div
                  key="err"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex items-start gap-2 text-xs sm:text-sm text-destructive"
                >
                  <HugeiconsIcon icon={AlertCircle} className="w-4 h-4 shrink-0 mt-0.5"  />
                  <span>{errorMessage}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Submit */}
            <Button
              type="submit"
              className="w-full bg-foreground hover:bg-foreground/90 text-background font-semibold text-sm md:text-base py-2 md:py-2.5"
              disabled={status === "loading"}
            >
              {status === "loading" ? (
                <HugeiconsIcon icon={Loader2} className="w-4 h-4 animate-spin mr-2"  />
              ) : (
                <HugeiconsIcon icon={ArrowRight} className="w-4 h-4 mr-2"  />
              )}
              {status === "loading" ? "Joining…" : "Reserve My Spot"}
            </Button>
          </form>

          <p className="text-center text-xs text-muted-foreground mt-4 md:mt-5">
            No spam. Unsubscribe at any time.
          </p>
        </motion.div>
      </div>
    </section>
  );
};

/**
 * WaitlistDialog — a modal wrapper around the waitlist email form.
 * Use this from Pricing, UseCase, Index, etc. to collect emails via a dialog.
 */
export function WaitlistDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const validateEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim() || !validateEmail(email)) {
      setStatus("error");
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setStatus("loading");

    try {
      const body: Record<string, string> = {
        email: email.trim(),
        source: "waitlist-dialog",
      };

      const endpoint = `${getBackendUrl()}/api/newsletter/subscribe`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        setStatus("success");
        setEmail("");
      } else {
        const data = await res.json().catch(() => ({}));
        const alreadySubscribed =
          res.status === 409 ||
          (data.error && String(data.error).toLowerCase().includes("already"));

        if (alreadySubscribed) {
          setStatus("success");
        } else {
          setStatus("error");
          setErrorMessage(data.error || "Something went wrong. Please try again.");
        }
      }
    } catch {
      setStatus("error");
      setErrorMessage("Network error. Please check your connection and try again.");
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      // Reset on close
      setTimeout(() => { setStatus("idle"); setEmail(""); setErrorMessage(""); }, 200);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-display font-semibold">
            {status === "success" ? "You're on the list!" : "Join the Early Access Waitlist"}
          </DialogTitle>
          <DialogDescription>
            {status === "success"
              ? "We'll notify you as soon as GenofX launches. Thanks for your interest!"
              : "Be among the first to access GenofX Cloud OS. Enter your email below."}
          </DialogDescription>
        </DialogHeader>

        {status === "success" ? (
          <div className="flex flex-col items-center py-4">
            <CheckCircle className="w-12 h-12 text-green-400 mb-3" />
            <p className="text-sm text-muted-foreground text-center">Check your inbox for a confirmation.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 mt-2">
            <div className="relative">
              <HugeiconsIcon icon={Mail} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"  />
              <Input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (status === "error") setStatus("idle"); }}
                className="pl-10 bg-muted/50 border-border focus:border-accent"
                disabled={status === "loading"}
              />
            </div>

            {status === "error" && errorMessage && (
              <div className="flex items-start gap-2 text-sm text-destructive">
                <HugeiconsIcon icon={AlertCircle} className="w-4 h-4 shrink-0 mt-0.5"  />
                <span>{errorMessage}</span>
              </div>
            )}

            <Button
              type="submit"
              className="w-full bg-white text-black hover:bg-white/90 font-semibold"
              disabled={status === "loading"}
            >
              {status === "loading" ? (
                <HugeiconsIcon icon={Loader2} className="w-4 h-4 animate-spin mr-2"  />
              ) : (
                <HugeiconsIcon icon={ArrowRight} className="w-4 h-4 mr-2"  />
              )}
              {status === "loading" ? "Joining…" : "Reserve My Spot"}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              No spam. Unsubscribe at any time.
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
