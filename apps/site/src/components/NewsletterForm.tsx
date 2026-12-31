import { useState, useRef, useCallback } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { AlertCircleIcon as AlertCircle, Loading03Icon as Loader2, Mail01Icon as Mail } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

export const NewsletterForm = () => {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  const containerRef = useRef<HTMLDivElement>(null);
  const {
    token: turnstileToken,
    reset: resetTurnstile,
    shouldUseTurnstile,
    requiresToken,
  } = useTurnstileWidget({
    siteKey: TURNSTILE_SITE_KEY,
    containerRef,
    theme: "dark",
    size: "compact",
  });

  const resetTurnstileGuard = useCallback(() => {
    resetTurnstile();
  }, [resetTurnstile]);

  const validateEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim()) {
      setStatus("error");
      setErrorMessage("Email is required");
      return;
    }
    if (!validateEmail(email)) {
      setStatus("error");
      setErrorMessage("Please enter a valid email");
      return;
    }
    if (requiresToken && !turnstileToken) {
      setStatus("error");
      setErrorMessage("Please complete the security check");
      return;
    }

    setStatus("loading");

    try {
      const body: Record<string, string> = {
        email: email.trim(),
        source: "footer-newsletter",
      };
      if (turnstileToken) body.turnstileToken = turnstileToken;

      const endpoint = `${getBackendUrl()}/api/newsletter/subscribe`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok || res.status === 409) {
        // 409 = already subscribed — treat as success
        setStatus("success");
        setEmail("");
        resetTurnstileGuard();
        setTimeout(() => setStatus("idle"), 4000);
      } else {
        const data = await res.json().catch(() => ({}));
        setStatus("error");
        setErrorMessage(data.error || "Something went wrong. Please try again.");
        resetTurnstileGuard();
      }
    } catch (err) {
      console.error("[NewsletterForm] submit error:", err);
      setStatus("error");
      setErrorMessage("Network error. Please try again.");
      resetTurnstileGuard();
    }
  };

  return (
    <div className="w-full max-w-md">
      <h4 className="font-display font-semibold mb-3 text-foreground">
        Stay Updated
      </h4>
      <p className="text-sm text-muted-foreground mb-4">
        Get the latest news and updates delivered to your inbox.
      </p>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <HugeiconsIcon icon={Mail} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"  />
            <Input
              type="email"
              placeholder="Enter your email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (status === "error") setStatus("idle");
              }}
              className="pl-10 bg-muted/50 border-border focus:border-accent"
              disabled={status === "loading"}
            />
          </div>
          <Button
            type="submit"
            className="bg-foreground hover:bg-foreground/90 text-background"
            disabled={status === "loading"}
          >
            {status === "loading" ? (
              <HugeiconsIcon icon={Loader2} className="w-4 h-4 animate-spin"  />
            ) : (
              "Subscribe"
            )}
          </Button>
        </div>

        {/* Compact Turnstile widget */}
        {shouldUseTurnstile && (
          <div ref={containerRef} className="min-h-[65px]" />
        )}

        {status === "success" && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-2 text-sm text-green-400"
          >
            <CheckCircle className="w-4 h-4" />
            <span>Thank you for subscribing!</span>
          </motion.div>
        )}

        {status === "error" && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-2 text-sm text-destructive"
          >
            <HugeiconsIcon icon={AlertCircle} className="w-4 h-4"  />
            <span>{errorMessage}</span>
          </motion.div>
        )}
      </form>
    </div>
  );
};

