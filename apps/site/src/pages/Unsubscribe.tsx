/**
 * /unsubscribe – Newsletter Unsubscribe Page
 *
 * Two entry points:
 *  1. User clicks link in email → GET /api/newsletter/unsubscribe?token=<b64>
 *     The backend processes the unsubscribe and redirects here with ?confirmed=1&email=...
 *
 *  2. User arrives directly (e.g. from footer link) → they can type their email
 *     and submit to POST /api/newsletter/unsubscribe
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { AlertCircleIcon as AlertCircle, ArrowLeft01Icon as ArrowLeft, Loading03Icon as Loader2, Mail01Icon as Mail } from '@hugeicons/core-free-icons';
import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useLocation, Link } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAnnouncement } from "@/contexts/AnnouncementContext";

import { getBackendUrl } from "@/lib/getBackendUrl";

function useQueryParams() {
  return new URLSearchParams(useLocation().search);
}

export default function UnsubscribePage() {
  const params = useQueryParams();
  const { isVisible: isAnnouncementVisible } = useAnnouncement();

  const isConfirmed = params.get("confirmed") === "1";
  const confirmedEmail = params.get("email") || "";

  const [email, setEmail] = useState(confirmedEmail);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">(
    isConfirmed ? "success" : "idle"
  );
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
      const res = await fetch(`${getBackendUrl()}/api/newsletter/unsubscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (res.ok) {
        setStatus("success");
      } else {
        const data = await res.json().catch(() => ({}));
        setStatus("error");
        setErrorMessage(data.error || "Something went wrong. Please try again.");
      }
    } catch (err) {
      console.error("[Unsubscribe] error:", err);
      setStatus("error");
      setErrorMessage("Network error. Please check your connection and try again.");
    }
  };

  return (
    <>
      <SEO title="Unsubscribe | GenofX" description="Unsubscribe from GenofX newsletter emails." noindex />
      <Navbar />
      <div className={isAnnouncementVisible ? "h-28" : "h-20"} />

      <main className="min-h-[70vh] flex items-center justify-center px-4 py-20">
        <div className="w-full max-w-md">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="bg-card border border-accent/20 rounded-2xl p-8 md:p-10 shadow-xl"
          >
            {status === "success" ? (
              /* ── Confirmed ─────────────────────────────────── */
              <div className="text-center">
                <CheckCircle className="w-14 h-14 text-green-400 mx-auto mb-4" />
                <h1 className="text-2xl font-display font-semibold mb-3">You're unsubscribed</h1>
                <p className="text-muted-foreground mb-6 leading-relaxed">
                  {confirmedEmail || email
                    ? `${confirmedEmail || email} has been removed from our mailing list.`
                    : "You've been successfully removed from our mailing list."}
                  {" "}You won't receive any further newsletter emails from GenofX.
                </p>
                <p className="text-sm text-muted-foreground mb-6">
                  Changed your mind?{" "}
                  <Link to="/" className="text-accent hover:underline">
                    Subscribe again on our homepage.
                  </Link>
                </p>
                <Link to="/">
                  <Button variant="outline" className="gap-2">
                    <HugeiconsIcon icon={ArrowLeft} className="w-4 h-4"  />
                    Back to GenofX
                  </Button>
                </Link>
              </div>
            ) : (
              /* ── Form ─────────────────────────────────────── */
              <>
                <div className="text-center mb-8">
                  <HugeiconsIcon icon={Mail} className="w-10 h-10 text-muted-foreground mx-auto mb-4"  />
                  <h1 className="text-2xl font-display font-semibold mb-2">Unsubscribe</h1>
                  <p className="text-muted-foreground text-sm leading-relaxed">
                    Enter your email address below and we'll remove it from our newsletter list immediately.
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="relative">
                    <HugeiconsIcon icon={Mail} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"  />
                    <Input
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (status === "error") setStatus("idle");
                      }}
                      className="pl-10 bg-muted/50 border-border focus:border-accent"
                      disabled={status === "loading"}
                      required
                    />
                  </div>

                  {status === "error" && errorMessage && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex items-center gap-2 text-sm text-destructive"
                    >
                      <HugeiconsIcon icon={AlertCircle} className="w-4 h-4 shrink-0"  />
                      <span>{errorMessage}</span>
                    </motion.div>
                  )}

                  <Button
                    type="submit"
                    variant="outline"
                    className="w-full border-destructive/40 text-destructive hover:bg-destructive/10"
                    disabled={status === "loading"}
                  >
                    {status === "loading" ? (
                      <><HugeiconsIcon icon={Loader2} className="w-4 h-4 animate-spin mr-2"  /> Processing…</>
                    ) : (
                      "Unsubscribe Me"
                    )}
                  </Button>
                </form>

                <p className="text-center text-xs text-muted-foreground mt-5">
                  You can always{" "}
                  <Link to="/#newsletter" className="text-accent hover:underline">
                    re-subscribe
                  </Link>{" "}
                  later.
                </p>
              </>
            )}
          </motion.div>
        </div>
      </main>

      <Footer />
    </>
  );
}
