/**
 * CosmoTierCards — Cloud OS v6 Pricing
 *
 * Renders the 2-plan pricing: Free ($0) and Enterprise ($12/mo).
 * v7: Free = unlimited compute (ad-funded), Enterprise = 50 hrs included.
 * Used on the home page (preview) and the full Pricing page.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon as X, CheckmarkSquare01Icon as Check, Clock01Icon as Clock, CpuIcon as Cpu, ElectricHomeIcon as Zap, HardDriveIcon as HardDrive, MonitorDotIcon as Monitor, SecurityCheckIcon as Shield, StarIcon as Star } from '@hugeicons/core-free-icons';
import { motion, useMotionValue, useTransform } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

function TiltCard({ children, className }: { children: React.ReactNode; className?: string }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useTransform(y, [-0.5, 0.5], [8, -8]);
  const rotateY = useTransform(x, [-0.5, 0.5], [-8, 8]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    x.set(nx);
    y.set(ny);
  };

  const handleMouseLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <motion.div
      style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface CosmoTierCardsProps {
  /** When true, shows a compact preview (used on home page) */
  compact?: boolean;
  /** Callback when a CTA is clicked */
  onJoinWaitlist?: () => void;
}

const FREE_FEATURES = [
  "1 GB personal storage",
  "File manager & Drive",
  "Community access",
  "Web-based tools",
  "No credit card required",
];

const FREE_EXCLUDED = [
  "App launching (Enterprise only)",
];

const ENTERPRISE_FEATURES = [
  "120 compute units/month",
  "10 GB personal storage",
  "1 concurrent session",
  "Up to 8 GB RAM / 4 vCPU",
  "Launch any web app",
  "Ad-free experience",
  "Budget limiter",
  "Priority support",
  "Scheduled & always-on running",
];

const ENTERPRISE_OVERAGE = [
  "$0.07/unit after 120 units",
  "$0.04/GB/month over 10 GB",
];

export function CosmoTierCards({ compact = false, onJoinWaitlist }: CosmoTierCardsProps) {
  return (
    <div className={`grid gap-6 ${compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 md:grid-cols-2"} max-w-4xl mx-auto`}>
      {/* Free Plan */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ delay: 0 }}
        style={{ perspective: "1000px" }}
      >
        <TiltCard className="relative h-full rounded-2xl p-6 flex flex-col gap-4 glass border border-border/50 hover:border-accent/30 hover:shadow-lg hover:shadow-accent/5 transition-shadow duration-300">
          <div className="absolute -top-3 left-6 flex items-center gap-1 px-3 py-1 bg-accent text-white text-[11px] font-semibold rounded-full">
            Start Here
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <HugeiconsIcon icon={Monitor} className="w-4 h-4 text-muted-foreground"  />
              <span className="text-sm font-semibold">Free</span>
              <Badge variant="secondary" className="text-[10px]">No credit card</Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">Unlimited usage, powered by ads</p>
          </div>

          <div>
            <span className="text-3xl font-semibold tabular-nums">$0</span>
            <span className="text-sm text-muted-foreground">/month</span>
          </div>

          {!compact && (
            <ul className="space-y-2 flex-1">
              {FREE_FEATURES.map((f) => (
                <li key={f} className="flex items-start gap-2 text-xs text-muted-foreground">
                  <HugeiconsIcon icon={Check} className="w-3.5 h-3.5 text-accent mt-0.5 shrink-0"  />
                  {f}
                </li>
              ))}
              {FREE_EXCLUDED.map((f) => (
                <li key={f} className="flex items-start gap-2 text-xs text-muted-foreground/60">
                  <HugeiconsIcon icon={X} className="w-3.5 h-3.5 text-muted-foreground/40 mt-0.5 shrink-0"  />
                  {f}
                </li>
              ))}
            </ul>
          )}

          {compact && (
            <div className="text-xs text-muted-foreground space-y-0.5">
              <div className="flex items-center gap-1.5"><HugeiconsIcon icon={HardDrive} className="w-3 h-3"  /> 1 GB storage · Community & Drive</div>
              <div className="flex items-center gap-1.5"><HugeiconsIcon icon={Shield} className="w-3 h-3"  /> No app launching on Free</div>
            </div>
          )}

          <Button
            size="sm"
            className="w-full mt-auto glass hover:bg-muted border-border"
            asChild
          >
            <a href="https://dash.genofx.com/auth/signup">Get Started</a>
          </Button>
        </TiltCard>
      </motion.div>

      {/* Enterprise Plan */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ delay: 0.08 }}
        style={{ perspective: "1000px" }}
      >
        <TiltCard className="relative h-full rounded-2xl p-6 flex flex-col gap-4 glass-intense border-2 border-accent shadow-xl shadow-accent/10 transition-shadow duration-300">
          <div className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center gap-1 px-3 py-1 bg-accent text-white text-[11px] font-semibold rounded-full">
            <HugeiconsIcon icon={Star} className="w-3 h-3 fill-current"  />
            Recommended
          </div>

          <div>
            <div className="flex items-center gap-2 mb-1">
              <HugeiconsIcon icon={Cpu} className="w-4 h-4 text-accent"  />
              <span className="text-sm font-semibold">Enterprise</span>
            </div>
            <p className="text-[11px] text-muted-foreground">No ads, more storage, predictable billing</p>
          </div>

          <div>
            <span className="text-3xl font-semibold tabular-nums">$12</span>
            <span className="text-sm text-muted-foreground">/month</span>
          </div>

          {!compact && (
            <>
              <ul className="space-y-2 flex-1">
                {ENTERPRISE_FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-xs text-muted-foreground">
                    <HugeiconsIcon icon={Check} className="w-3.5 h-3.5 text-accent mt-0.5 shrink-0"  />
                    {f}
                  </li>
                ))}
              </ul>
              <div className="border-t border-border/30 pt-2 mt-1">
                <p className="text-[10px] text-muted-foreground/70 font-medium mb-1">After 120 units:</p>
                <ul className="space-y-1">
                  {ENTERPRISE_OVERAGE.map((f) => (
                    <li key={f} className="text-[10px] text-muted-foreground/60">{f}</li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {compact && (
            <div className="text-xs text-muted-foreground space-y-0.5">
              <div className="flex items-center gap-1.5"><HugeiconsIcon icon={Clock} className="w-3 h-3"  /> 120 compute units/mo · No ads</div>
              <div className="flex items-center gap-1.5"><HugeiconsIcon icon={HardDrive} className="w-3 h-3"  /> 10 GB storage · Budget limiter</div>
            </div>
          )}

          <Button
            size="sm"
            className="w-full mt-auto bg-white text-black hover:bg-white/90"
            asChild
          >
            <a href="https://dash.genofx.com/auth/signup">
              <HugeiconsIcon icon={Zap} className="w-3.5 h-3.5 mr-1.5"  />
              Get Enterprise
            </a>
          </Button>
        </TiltCard>
      </motion.div>
    </div>
  );
}
