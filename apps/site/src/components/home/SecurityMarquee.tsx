/**
 * SecurityMarquee — a minimal, always-moving row of security assurances with green checks.
 * Meant to make GenofX *feel* safe at a glance. Links to /security for the full detail.
 * Reuses the same framer-motion marquee pattern as TweetMarquee.
 */
import { motion } from "framer-motion";
import { Check, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

const ASSURANCES = [
  "AES-256 encryption at rest",
  "TLS / HTTPS everywhere",
  "Write-once, show-once secrets",
  "Secrets never leave the vault in plaintext",
  "Per-account tenant isolation",
  "Ownership enforced on every request",
  "Brute-force & rate-limit protection",
  "Least-privilege access",
  "Two-factor authentication",
  "No surprise bills — hard usage stops",
];

const ROW = [...ASSURANCES, ...ASSURANCES];

export function SecurityMarquee() {
  return (
    <section className="has-scene-bg py-16 px-6 section-divider">
      <div className="scene-bg" aria-hidden><img src="/scene/lions.svg" alt="" /></div>
      <div className="container mx-auto text-center mb-8">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/25 bg-emerald-500/5 mb-4">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span className="text-xs font-medium text-emerald-500">Secure by default</span>
        </div>
        <h2 className="text-3xl md:text-4xl font-display font-semibold"><span className="text-plate px-5 py-2 inline-block">Your code, data &amp; secrets — protected</span></h2>
        <p className="text-muted-foreground mt-2 max-w-xl mx-auto"><span className="text-plate px-4 py-1.5 inline-block">
          Security isn't a toggle on GenofX, it's the default.{" "}
          <Link to="/security" className="text-accent hover:underline">See how we protect you →</Link>
        </span></p>
      </div>

      <div className="relative flex overflow-hidden" aria-hidden="true">

        <motion.div
          className="flex gap-3 items-stretch"
          animate={{ x: ["0%", "-50%"] }}
          transition={{ x: { repeat: Infinity, repeatType: "loop", duration: 45, ease: "linear" } }}
          style={{ width: "max-content" }}
        >
          {ROW.map((text, i) => (
            <div
              key={`${text}-${i}`}
              className="flex items-center gap-2 whitespace-nowrap rounded-full border border-border/40 bg-card/30 px-4 py-2 text-sm"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15">
                <Check className="h-3 w-3 text-emerald-500" />
              </span>
              <span className="text-foreground/80">{text}</span>
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
