import { motion } from "framer-motion";
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkSquare01Icon as Check, ElectricHomeIcon as Zap } from '@hugeicons/core-free-icons';
import { PageLayout } from "@/components/PageLayout";
import { NoiseBanner } from "@/components/NoiseBanner";
import { Button } from "@/components/ui/button";
import { KoboyoIcon } from "@/components/KoboyoIcon";
import { SEO } from "@/components/SEO";
import { ElectricBorder } from "@/components/ElectricBorder";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
// Canonical pricing — single source of truth shared with public/pricing.txt (generated).
// Edit src/data/pricingData.js to update BOTH this page and /pricing.txt.
import { FREE_TIER, METER_RATES, BONUS_TIERS } from "@/data/pricingData.js";

// PRICING v18 — credit-only, pay-as-you-go (see src/data/pricingData.js)

export default function Pricing() {
  return (
    <PageLayout>
      <SEO
        title="Pricing | GenofX — deploy anything, pay for what you use"
        description="One balance for everything: hosting, functions, pages, database and storage. Pay once, use forever, no subscriptions. Load credits (min $10) — 1 credit = $0.01, never expires."
        keywords={["ai hosting pricing", "paas pricing", "pay as you go hosting", "deploy any app", "credit based hosting", "no subscription hosting"]}
        canonical="https://genofx.com/pricing"
      />
      <NoiseBanner color="#c2410c" title="Deploy Anything. Pay for What You Use." pattern={4} subtitle="One balance powers hosting, functions, database and storage. No subscriptions." />

      <section className="pt-12 pb-20">
        <div className="container mx-auto px-4">
          {/* Plan Cards — Free is 1x, Enterprise is 2x width */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto mb-20 px-4">
            {/* Free Plan — 1 column */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl p-6 glass border border-border/50 hover:border-accent/30 transition-all duration-300"
            >
              <h3 className="text-lg font-semibold mb-1">Free</h3>
              <p className="text-muted-foreground text-xs mb-5">Start building. No credit card.</p>

              <div className="mb-5">
                <span className="text-4xl font-display font-semibold">$0</span>
                <span className="text-muted-foreground text-xs ml-2">forever</span>
              </div>

              <p className="text-xs text-muted-foreground mb-4">Each month: 100K function requests, 100K GB-seconds, 1 GB storage, 100 build minutes. After that, your credits pay for what you use. No credits? We stop and tell you, never a surprise charge.</p>

              <ul className="space-y-2.5 mb-6">
                {FREE_TIER.map((f, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <HugeiconsIcon icon={Check} className="w-4 h-4 text-accent mt-0.5 flex-shrink-0"  />
                    <span className="text-foreground/80">{f}</span>
                  </li>
                ))}
              </ul>

              <a
                href="https://dash.genofx.com/auth/signup"
                className="w-full text-sm h-10 flex items-center justify-center rounded-md border border-border bg-transparent hover:bg-muted transition-colors font-medium"
              >
                Get Started Free
              </a>
            </motion.div>

            {/* Enterprise Plan — 2 columns wide */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="md:col-span-2"
            >
              <ElectricBorder color="#6e1af4" speed={1.4} chaos={0.17} borderRadius={16}>
                <div className="rounded-2xl p-6 md:p-8 glass-intense border border-accent/30 shadow-lg shadow-accent/10 relative">
                  <div className="absolute top-0 right-0 bg-accent text-white text-[10px] font-semibold px-3 py-1 rounded-bl-xl rounded-tr-xl flex items-center gap-1">
                    <HugeiconsIcon icon={Zap} className="w-3 h-3"  /> RECOMMENDED
                  </div>

                  <h3 className="text-lg font-semibold mb-1">Pay As You Go</h3>
                  <p className="text-muted-foreground text-sm mb-6">One balance for everything — hosting, functions, database and storage. Load once, spend as you go, never expires. <span className="text-foreground/50 text-xs">(min $10, 1 credit = $0.01)</span></p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Left column — features */}
                    <div>
                      <ul className="space-y-2.5">
                        {[
                          "Host unlimited apps (any framework)",
                          "One balance across every service",
                          "Balance never expires",
                          "Bring your own domain + free SSL",
                          "Storage scales with usage",
                          "Spend limit you set, so usage stops where you say",
                        ].map((f, i) => (
                          <li key={i} className="flex items-start gap-2 text-sm">
                            <HugeiconsIcon icon={Check} className="w-4 h-4 text-accent mt-0.5 flex-shrink-0"  />
                            <span className="text-foreground/80">{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Right column — meters + bonuses */}
                    <div>
                      {/* Meter rates */}
                      <div className="mb-6">
                        <p className="text-xs font-semibold text-foreground/70 mb-3">Usage rates:</p>
                        <div className="space-y-2">
                          {METER_RATES.filter(m => ['hosting_app','hosting_ram','hosting_egress','hosting_build','compute','compute_gbs','db_rows_read','db_rows_written','storage','queue_ops'].includes(m.key)).map(m => (
                            <div key={m.key} className="flex justify-between text-sm px-3 py-2 rounded-lg bg-muted/30">
                              <span className="text-muted-foreground">{m.label}</span>
                              <span className="font-medium">{m.rate}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Bonus tiers — clear list */}
                      <div className="rounded-xl border border-border/40 p-4">
                        <p className="text-sm font-semibold text-foreground mb-1">Extra credits on larger deposits</p>
                        <p className="text-xs text-muted-foreground mb-3">The more you load at once, the more bonus you get.</p>
                        <div className="space-y-2">
                          {BONUS_TIERS.map(t => (
                            <div key={t.amount} className="flex items-center justify-between text-sm px-3 py-2 rounded-lg bg-muted/20">
                              <span className="text-muted-foreground">Deposit {t.amount}</span>
                              <span className="font-semibold text-accent">{t.pct}</span>
                              <span className="text-xs text-foreground/60">{t.result}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <a
                    href="https://dash.genofx.com/auth/signup"
                    className="w-full mt-6 flex items-center justify-center gap-2 bg-white hover:bg-white/90 text-black font-medium py-3 rounded-xl text-sm transition-all"
                  >
                    Start Building — Load Credits
                  </a>
                </div>
              </ElectricBorder>
            </motion.div>
          </div>

          {/* Pricing Calculator */}
          <div className="max-w-2xl mx-auto mb-20">
            <h3 className="text-3xl font-display font-semibold text-center mb-4">Estimate your cost</h3>
            <p className="text-center text-muted-foreground mb-10">
              Adjust the sliders to see what you'd spend monthly.
            </p>
          </div>

          {/* FAQ */}
          <section className="mt-12 pt-12 border-t border-border">
            <KoboyoIcon name="thinking" className="h-16 w-auto text-accent/30 mx-auto mb-3 block" />
            <h2 className="text-3xl font-display font-semibold text-center mb-12">Questions</h2>
            <div className="max-w-3xl mx-auto">
              <Accordion type="single" collapsible className="w-full">
                {FAQS.map((faq, i) => (
                  <AccordionItem key={i} value={`faq-${i}`}>
                    <AccordionTrigger className="text-left font-medium">{faq.q}</AccordionTrigger>
                    <AccordionContent className="text-muted-foreground leading-relaxed">
                      {faq.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </section>

          {/* Detailed rates — the long tail, deliberately small */}
          <section className="mt-10 pt-8 border-t border-border">
            <div className="max-w-3xl mx-auto">
              <h3 className="text-sm font-semibold text-center mb-4">Detailed rates</h3>
              <div className="overflow-x-auto rounded-xl border border-border/40">
                <table className="w-full text-xs">
                  <tbody>
                    {METER_RATES.map((m) => (
                      <tr key={m.key} className="border-b border-border/40 last:border-0">
                        <td className="px-4 py-2 text-muted-foreground">{m.label}</td>
                        <td className="px-4 py-2 font-medium text-right whitespace-nowrap">{m.rate}</td>
                        {m.note ? <td className="px-4 py-2 text-muted-foreground/70 text-right hidden sm:table-cell">{m.note}</td> : <td className="hidden sm:table-cell" />}
                      </tr>
                    ))}
                    <tr className="border-t border-border/40">
                      <td className="px-4 py-2 text-muted-foreground">Functions & Pages egress</td>
                      <td className="px-4 py-2 font-medium text-right whitespace-nowrap text-accent">$0.00</td>
                      <td className="px-4 py-2 text-muted-foreground/70 text-right hidden sm:table-cell">Zero egress (edge)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-muted-foreground/60 text-center mt-3">Edge services (Functions, Pages) have zero egress. Hosting (your own servers) is metered per GB of outgoing transfer.</p>
            </div>
          </section>
        </div>
      </section>
    </PageLayout>
  );
}

const FAQS = [
  {
    q: "How does it work?",
    a: "Load credits once (min $10) — 1 credit = $0.01. Everything you use (hosting, functions, pages, database and storage) draws from that single balance. No subscriptions, no separate plans. The balance never expires; usage just deducts as it happens.",
  },
  {
    q: "What is AI Hosting?",
    a: "Point the AI at any project, public repo, or private repo and it deploys and runs it on real infrastructure — any framework, HTTPS out of the box, no devops. Each running app is $4.00/month per 256MB, deducted from your credit balance. Your free app sleeps when idle so it costs nothing until it's used.",
  },
  {
    q: "Are there any limits?",
    a: "No artificial caps on how much you build. Running apps and metered usage (functions, storage, database) draw from your balance, so the practical limit is simply your credits. The free tier includes one always-available (sleeps-on-idle) hosted app plus generous per-service allowances.",
  },
  {
    q: "What about Free plan limits?",
    a: "Free tier includes 100K function requests, 100K GB-seconds, 1 GB storage and 100 build minutes each month. After that, load credits and pay only for what you use. A simple page costs around 26 credits ($0.26), a medium app (accounts, database) about 55 credits ($0.55), and a large multi-service app around $1. If you have no credits we stop and tell you; you are never charged without a balance.",
  },
  {
    q: "How is storage charged?",
    a: "$0.08 per GB per month, deducted from your credit balance. Free plan includes 1 GB. When credits run out, paid usage stops until you add more. Nothing is charged past your balance.",
  },
  {
    q: "What are bonus credits?",
    a: "Load more, get more. $25 gives you $26.25. $100 gives you $110. $250+ gives you 12% extra. Applied instantly on purchase.",
  },
  {
    q: "Can I get a refund?",
    a: "No. Credits are non-refundable. They never expire, so there's no risk of losing them.",
  },
  {
    q: "Where does my code run?",
    a: "Functions on AWS Lambda (us-east-1, 128MB, 1s timeout). Pages on Cloudflare R2 (global CDN). Database is R2-backed NoSQL. Email via AWS SES with DKIM.",
  },
  {
    q: "Is bandwidth free?",
    a: "Yes for edge services. Functions and Pages run on Cloudflare's edge — unlimited bandwidth, zero egress fees, ever. Hosted apps meter outgoing transfer at $0.25/GB.",
  },
];
