/**
 * CloudOSExplainer — Cloud OS v4
 *
 * 5-step animated flow showing how GenofX works:
 * 1. Open browser
 * 2. Click "Launch"
 * 3. Apps stream to you
 * 4. Run any app
 * 5. Files save automatically
 *
 * Each step animates in on scroll using framer-motion whileInView.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { GlobalIcon as Globe, HardDriveIcon as HardDrive, LayerIcon as Layers, MonitorDotIcon as Monitor, Wifi01Icon as Wifi } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";

const STEPS = [
  {
    icon: Globe,
    number: "01",
    title: "Open your browser",
    description:
      "No downloads, no plugins, no setup. Just open GenofX in Chrome, Firefox, or Safari.",
    color: "#5C9CFF",
  },
  {
    icon: Monitor,
    number: "02",
    title: "Launch your workspace",
    description:
      "Your apps launch in seconds. Click once and you're ready to work — it's that simple.",
    color: "#FF5C9C",
  },
  {
    icon: Wifi,
    number: "03",
    title: "Everything streams to your browser",
    description:
      "Your desktop apps stream live to your browser tab. Mouse, keyboard, and clipboard all work seamlessly.",
    color: "#6e1af4",
  },
  {
    icon: Layers,
    number: "04",
    title: "Launch any web app instantly",
    description:
      "n8n, Gitea, Grafana, VS Code — 50+ open-source apps ready in one click. No installs, no config.",
    color: "#FFC55C",
  },
  {
    icon: HardDrive,
    number: "05",
    title: "Your files save automatically",
    description:
      "Your files save automatically to the cloud. Pick up where you left off, from any device.",
    color: "#5CFF9C",
  },
];

export function CloudOSExplainer() {
  return (
    <section className="py-24 relative overflow-hidden">
      {/* Ambient glow */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-[#6e1af4]/5 blur-[120px] rounded-full" />
      </div>

      <div className="container mx-auto px-4 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl md:text-5xl font-display font-semibold mb-4">
            How it <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#6e1af4] to-[#e1dfea]">works</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-xl mx-auto">
            From browser to powerful desktop apps in seconds.
          </p>
        </motion.div>

        <div className="max-w-3xl mx-auto space-y-4">
          {STEPS.map((step, i) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.number}
                initial={{ opacity: 0, x: i % 2 === 0 ? -30 : 30 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ delay: 0.05 * i, duration: 0.5, ease: "easeOut" }}
                className="group flex items-start gap-5 glass rounded-2xl p-5 border border-border/50 hover:border-accent/30 transition-colors"
              >
                {/* Step number + icon */}
                <div className="shrink-0 flex flex-col items-center gap-2">
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center shadow-lg"
                    style={{ background: `${step.color}18`, border: `1px solid ${step.color}30` }}
                  >
                    <Icon className="w-5 h-5" style={{ color: step.color }} />
                  </div>
                  {i < STEPS.length - 1 && (
                    <div className="w-px h-6 bg-border/40" />
                  )}
                </div>

                {/* Content */}
                <div className="pt-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[11px] font-semibold text-muted-foreground/50 uppercase ">
                      {step.number}
                    </span>
                    <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{step.description}</p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
