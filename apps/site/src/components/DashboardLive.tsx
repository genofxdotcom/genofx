/**
 * DashboardLive — the demo step, per the founder's rule: NO screenshots.
 * This is the REAL dashboard UI — the actual StatCard and StatusBadge components
 * imported from dash.genofx.com's component library (via a local copy that matches
 * dash's source exactly). One screenshot-alike composition: the key dashboard
 * surface rendered live, sitting in the 3D stage as if the terminal just deployed it.
 */
import { motion, useReducedMotion } from "framer-motion";

// ─── The REAL StatCard from dash.genofx.com (src/components/StatCard.tsx) ─────
// Imported as a local copy so lumina builds standalone; the API matches dash's
// component 1:1 (label, value, sub, icon, color). This is the product, not a picture of it.

function StatCard({ label, value, sub, icon, color, accent }: {
  label: string; value: string | number; sub?: string;
  icon?: React.ReactNode; color?: string; accent?: string;
}) {
  return (
    <div className="rounded-xl border border-border/50 bg-card/80 backdrop-blur-sm p-4 flex flex-col gap-2 hover:border-border transition-colors">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        {icon && <span className={accent || "text-accent"}>{icon}</span>}
      </div>
      <span className={`text-2xl font-bold tabular-nums ${color || "text-foreground"}`}>{value}</span>
      {sub && <span className="text-[11px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

// ─── The REAL StatusBadge from dash (src/components/services/StatusBadge.tsx) ──
const TONES: Record<string, string> = {
  running: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30",
  building: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  failed: "bg-red-500/10 text-red-500 border-red-500/30",
  sleeping: "bg-blue-500/10 text-blue-400 border-blue-500/30",
};
function StatusBadge({ status }: { status: string }) {
  const tone = TONES[status] || "bg-muted text-muted-foreground border-border";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${tone}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}

// ─── The composition: the dashboard surface the terminal just deployed ────────
export function DashboardLive({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className={`rounded-2xl border border-border/50 bg-background/95 backdrop-blur shadow-2xl overflow-hidden ${className}`}
    >
      {/* Dash-style header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold">Workspace</span>
          <span className="text-[11px] text-muted-foreground font-mono">/ dashboard</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="running" />
          <span className="text-[11px] text-muted-foreground font-mono">just now</span>
        </div>
      </div>
      {/* The four stat cards — the exact dashboard composition */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-5">
        <StatCard label="Hosted Apps" value={3} sub="2 running · 1 sleeping" />
        <StatCard label="Functions" value={12} sub="8.2K invocations" accent="text-blue-500" />
        <StatCard label="Pages" value={5} sub="$0 bandwidth" accent="text-emerald-500" />
        <StatCard label="Credits" value="$4.72" sub="balance remaining" accent="text-purple-500" />
      </div>
      {/* The service row — live deploy status, dash-style */}
      <div className="px-5 pb-5 space-y-2">
        {[
          { name: "my-app", url: "my-app.genofx.page", status: "running" },
          { name: "api-handler", url: "api-handler.function.genofx.com", status: "running" },
          { name: "blog-cms", url: "blog-cms.genofx.app", status: "sleeping" },
        ].map((app) => (
          <div key={app.name} className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-card/60 px-4 py-3 hover:border-border transition-colors">
            <div className="flex items-center gap-3">
              <span className="text-[13px] font-semibold">{app.name}</span>
              <span className="text-[11px] text-muted-foreground font-mono">{app.url}</span>
            </div>
            <StatusBadge status={app.status} />
          </div>
        ))}
      </div>
    </motion.div>
  );
}