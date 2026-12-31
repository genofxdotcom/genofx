/**
 * IntegrationsMarquee — Web Apps Library preview
 *
 * 4-row marquee of available web apps from the GenofX catalog.
 * Actual open-source apps only — no proprietary software.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Activity01Icon as Activity, BarChartHorizontalIcon as BarChart3, Clock01Icon as Clock, CodeIcon as FileCode, Database01Icon as Database, DockerIcon as Container, ElectricHomeIcon as Zap, GitBranchIcon as GitBranch, GlobalIcon as Globe, LayerIcon as Layers, Message01Icon as MessageSquare, PenTool01Icon as PenTool, RadioIcon as Radio, Search01Icon as Search, SecurityCheckIcon as Shield, ServerStack01Icon as Server, TerminalIcon as Terminal, WorkflowIcon as Workflow } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";

const WEBAPPS = [
  { name: "n8n",           icon: Workflow,       color: "#EA4B71" },
  { name: "Gitea",         icon: GitBranch,      color: "#0075AA" },
  { name: "Grafana",       icon: BarChart3,      color: "#F46800" },
  { name: "Uptime Kuma",   icon: Activity,       color: "#5CDD8B" },
  { name: "Excalidraw",    icon: PenTool,        color: "#6965DB" },
  { name: "VS Code",       icon: FileCode,       color: "#007ACC" },
  { name: "Portainer",     icon: Container,      color: "#13BEF9" },
  { name: "Heimdall",      icon: Globe,          color: "#3E9B4F" },
  { name: "Vaultwarden",   icon: Shield,         color: "#175DDC" },
  { name: "PostgreSQL",    icon: Database,       color: "#336791" },
  { name: "Mattermost",    icon: MessageSquare,  color: "#0058CC" },
  { name: "Cron Jobs",     icon: Clock,          color: "#8B5CF6" },
  { name: "Outline",       icon: BookOpen,       color: "#0069FF" },
  { name: "Nginx PM",      icon: Server,         color: "#F05432" },
  { name: "Baserow",       icon: Layers,         color: "#00B1FF" },
  { name: "Plausible",     icon: BarChart3,      color: "#5850EC" },
  { name: "SearXNG",       icon: Search,         color: "#3050FF" },
  { name: "Netdata",       icon: Radio,          color: "#00AB44" },
  { name: "Zammad",        icon: Cog,            color: "#D0021B" },
  { name: "Appsmith",      icon: Zap,            color: "#FF6D2A" },
];

const ROWS = [
  [...WEBAPPS.slice(0, 5),  ...WEBAPPS.slice(0, 5),  ...WEBAPPS.slice(0, 5)],
  [...WEBAPPS.slice(5, 10), ...WEBAPPS.slice(5, 10),  ...WEBAPPS.slice(5, 10)],
  [...WEBAPPS.slice(10, 15),...WEBAPPS.slice(10, 15), ...WEBAPPS.slice(10, 15)],
  [...WEBAPPS.slice(15, 20),...WEBAPPS.slice(15, 20), ...WEBAPPS.slice(15, 20)],
];

function AppChip({ name, icon: Icon, color }: { name: string; icon: React.ElementType; color: string }) {
  return (
    <div
      className="flex items-center gap-2.5 px-4 py-2.5 glass rounded-xl border border-border/50 hover:border-accent/30 transition-colors flex-shrink-0 cursor-default"
      title={name}
    >
      <Icon className="w-5 h-5 shrink-0" style={{ color }} />
      <span className="text-sm font-medium text-foreground/80 whitespace-nowrap">{name}</span>
    </div>
  );
}

export const IntegrationsMarquee = () => {
  return (
    <div className="w-full py-12 overflow-hidden">
      <div className="container mx-auto px-4 mb-8 text-center">
        <h2 className="text-3xl md:text-5xl font-display font-semibold mb-4 ">
          Web App Library
        </h2>
        <p className="text-sm font-medium text-muted-foreground uppercase ">
          50+ web apps ready to launch · one click · runs in your browser
        </p>
      </div>

      {ROWS.map((row, rowIndex) => {
        const isReverse = rowIndex % 2 !== 0;
        const duration = 50 + rowIndex * 8;

        return (
          <div key={rowIndex} className={`relative flex overflow-hidden ${rowIndex < ROWS.length - 1 ? "mb-3" : ""}`}>
            <div className="absolute left-0 top-0 bottom-0 w-48 z-10 bg-gradient-to-r from-background to-transparent pointer-events-none" />
            <div className="absolute right-0 top-0 bottom-0 w-48 z-10 bg-gradient-to-l from-background to-transparent pointer-events-none" />

            <motion.div
              className="flex gap-3 items-center"
              animate={isReverse ? { x: ["-66.666%", "0%"] } : { x: ["0%", "-66.666%"] }}
              transition={{
                x: { repeat: Infinity, repeatType: "loop", duration, ease: "linear" },
              }}
              style={{ width: "max-content" }}
            >
              {row.map((app, i) => (
                <AppChip key={`r${rowIndex}-${i}`} name={app.name} icon={app.icon} color={app.color} />
              ))}
            </motion.div>
          </div>
        );
      })}
    </div>
  );
};
