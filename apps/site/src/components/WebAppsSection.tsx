/**
 * WebAppsSection — Homepage section for GenofX Apps (web app hosting)
 * Highlights the web apps marketplace and personal Docker hosting feature.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { GlobalIcon as Globe, LockIcon as Lock, Rocket01Icon as Rocket, ServerStack01Icon as Server } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";

const FEATURED_APPS = [
  { name: "n8n", description: "Workflow automation", icon: "⚡" },
  { name: "Gitea", description: "Self-hosted Git", icon: "🔀" },
  { name: "Grafana", description: "Monitoring dashboards", icon: "📊" },
  { name: "Excalidraw", description: "Virtual whiteboard", icon: "🎨" },
  { name: "Uptime Kuma", description: "Status monitoring", icon: "🟢" },
  { name: "Any Docker App", description: "Deploy your own", icon: "🐳" },
];

export function WebAppsSection() {
  return (
    <section id="webapps" className="py-20 relative overflow-hidden">
      {/* Background glow */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-accent/5 rounded-full blur-3xl" />
      </div>

      <div className="container mx-auto px-4 relative z-10">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent/10 border border-accent/20 text-accent text-xs font-medium mb-4">
            <HugeiconsIcon icon={Globe} className="w-3.5 h-3.5"  />
            New: GenofX Apps
          </div>
          <h2 className="text-3xl md:text-4xl font-display font-semibold mb-4">
            Host any web app in your workspace
          </h2>
          <p className="text-muted-foreground max-w-2xl mx-auto text-base">
            Deploy Docker containers with one click. Run n8n, Gitea, Grafana, or any custom app — 
            private for yourself or published for the community.
          </p>
        </motion.div>

        {/* Feature cards grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12 max-w-4xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0 }}
            className="glass border border-border/50 rounded-2xl p-6 text-center"
          >
            <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center mx-auto mb-3">
              <HugeiconsIcon icon={Rocket} className="h-5 w-5 text-accent"  />
            </div>
            <h3 className="font-semibold text-sm mb-1">One-Click Deploy</h3>
            <p className="text-xs text-muted-foreground">Browse the library, click Deploy, app runs in your browser.</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="glass border border-border/50 rounded-2xl p-6 text-center"
          >
            <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center mx-auto mb-3">
              <HugeiconsIcon icon={Lock} className="h-5 w-5 text-accent"  />
            </div>
            <h3 className="font-semibold text-sm mb-1">Private or Public</h3>
            <p className="text-xs text-muted-foreground">Deploy privately for yourself or publish to the community library.</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="glass border border-border/50 rounded-2xl p-6 text-center"
          >
            <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center mx-auto mb-3">
              <HugeiconsIcon icon={Server} className="h-5 w-5 text-accent"  />
            </div>
            <h3 className="font-semibold text-sm mb-1">Any Docker Image</h3>
            <p className="text-xs text-muted-foreground">Provide any Docker Hub image URL — we handle the infrastructure.</p>
          </motion.div>
        </div>

        {/* Featured apps strip */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="max-w-3xl mx-auto"
        >
          <p className="text-xs text-muted-foreground text-center mb-4 font-medium uppercase ">Popular apps in the library</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            {FEATURED_APPS.map((app, i) => (
              <motion.div
                key={app.name}
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                className="glass border border-border/30 rounded-xl p-3 text-center hover:border-accent/40 transition-colors"
              >
                <span className="text-2xl block mb-1">{app.icon}</span>
                <p className="text-[11px] font-semibold">{app.name}</p>
                <p className="text-[9px] text-muted-foreground">{app.description}</p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
