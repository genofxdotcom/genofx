import { HugeiconsIcon } from '@hugeicons/react';
import { Activity01Icon as Activity, BarChartHorizontalIcon as BarChart3, CodeIcon as FileCode, ElectricHomeIcon as Zap, GitBranchIcon as GitBranch, WorkflowIcon as Workflow } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";

// Real open-source web apps available in the GenofX catalog
const APPS = [
  { name: "n8n",         description: "Workflow automation", icon: Workflow,  color: "#EA4B71" },
  { name: "Gitea",       description: "Self-hosted Git",      icon: GitBranch, color: "#0075AA" },
  { name: "Grafana",     description: "Monitoring dashboards",icon: BarChart3, color: "#F46800" },
  { name: "Uptime Kuma", description: "Status monitoring",    icon: Activity,  color: "#5CDD8B" },
  { name: "VS Code",     description: "Code editor",          icon: FileCode,  color: "#007ACC" },
  { name: "Appsmith",    description: "Internal tools",       icon: Zap,       color: "#FF6D2A" },
];

export function OpenSourceToolsGrid() {
  return (
    <section className="py-24 relative overflow-hidden">
      <div className="container mx-auto px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl md:text-5xl font-display font-semibold mb-4">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#6E1AF4] to-[#e1dfea]">
              Open-Source Apps.
            </span>{" "}
            Free to launch.
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            Every app in the library is open source. One click to launch — no setup, no config, runs in your browser.
          </p>
        </motion.div>

        <div className="max-w-4xl mx-auto">
          {/* Apps grid */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 mb-8">
            {APPS.map((app, i) => (
              <motion.div
                key={app.name}
                initial={{ opacity: 0, scale: 0.8 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                whileHover={{ scale: 1.08, y: -4 }}
                className="glass rounded-xl p-3 flex flex-col items-center gap-2 border border-border/50 hover:border-accent/30 transition-colors cursor-default"
              >
                <app.icon className="w-6 h-6" style={{ color: app.color }} />
                <span className="text-[10px] font-medium text-muted-foreground text-center leading-tight">{app.name}</span>
              </motion.div>
            ))}
          </div>

          {/* Summary bar */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.3 }}
            className="glass-intense rounded-2xl p-6 border border-accent/20 flex flex-col sm:flex-row items-center justify-between gap-6"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center">
                <HugeiconsIcon icon={Zap} className="w-6 h-6 text-accent"  />
              </div>
              <div>
                <p className="font-semibold text-foreground">50+ Apps Available</p>
                <p className="text-sm text-muted-foreground">n8n, Gitea, Grafana, VS Code and more</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <p className="text-2xl font-semibold text-accent">1 click</p>
                <p className="text-xs text-muted-foreground">to launch</p>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
