/**
 * The platform as one network: five services joined to the GenofX core by straight, right-angled routes. Each route is
 * a dotted base line with a glow that travels along it. Hosting is the live service, in cosmic red. Under reduced
 * motion the glow is hidden and the routes still show.
 */
import { useId } from "react";

type Pt = [number, number];
const LINE = "#3a3a42";
const GLOW = "#C3A7FF";
const RED = "#D93A48";
const CORE = { x: 280, y: 200, w: 132, h: 52 };

const SERVICES: { id: string; label: string; x: number; y: number; route: Pt[]; color?: string; delay: number }[] = [
  { id: "hosting", label: "Hosting", x: 90, y: 96, route: [[CORE.x - CORE.w / 2, 188], [90, 188], [90, 112]], color: RED, delay: 0 },
  { id: "functions", label: "Functions", x: 470, y: 96, route: [[CORE.x + CORE.w / 2, 188], [470, 188], [470, 112]], delay: 0.9 },
  { id: "pages", label: "Pages", x: 90, y: 304, route: [[CORE.x - CORE.w / 2, 212], [90, 212], [90, 288]], delay: 1.8 },
  { id: "database", label: "Database", x: 470, y: 304, route: [[CORE.x + CORE.w / 2, 212], [470, 212], [470, 288]], delay: 2.6 },
  { id: "storage", label: "Storage", x: 280, y: 362, route: [[CORE.x, CORE.y + CORE.h / 2], [CORE.x, 330]], delay: 3.4 },
];

export function InfraMap({ className = "" }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const filter = `glow-${uid}`;
  return (
    <svg viewBox="0 0 560 400" className={`h-auto w-full ${className}`} role="img" aria-label="GenofX services connected to one platform core">
      <style>{`
        .net-glow { animation-name: net-travel; animation-iteration-count: infinite; animation-timing-function: linear; animation-duration: 3.6s; }
        @keyframes net-travel { from { stroke-dashoffset: 100; } to { stroke-dashoffset: -14; } }
      `}</style>
      <defs>
        <filter id={filter} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="1.8" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      {SERVICES.map((s) => {
        const d = s.route.map((p) => p.join(",")).join(" ");
        const c = s.color ?? GLOW;
        return (
          <g key={s.id}>
            <polyline points={d} fill="none" stroke={LINE} strokeWidth="1.1" strokeDasharray="1 5" strokeLinecap="round" strokeLinejoin="round" />
            <polyline
              points={d}
              fill="none"
              stroke={c}
              strokeWidth="1.6"
              strokeLinejoin="round"
              pathLength={100}
              strokeDasharray="14 100"
              filter={`url(#${filter})`}
              className="net-glow motion-reduce:hidden"
              style={{ animationDelay: `${s.delay}s` }}
            />
          </g>
        );
      })}
      {/* the core */}
      <rect x={CORE.x - CORE.w / 2} y={CORE.y - CORE.h / 2} width={CORE.w} height={CORE.h} rx="4" fill="#0d0d10" stroke={GLOW} strokeOpacity="0.6" strokeWidth="1.2" />
      <text x={CORE.x} y={CORE.y + 5} textAnchor="middle" className="fill-[#f4f4f5] font-mono" fontSize="13">GenofX</text>
      {/* the services */}
      {SERVICES.map((s) => (
        <g key={`box-${s.id}`}>
          <rect x={s.x - 52} y={s.y - 16} width="104" height="32" rx="3" fill="#0d0d10" stroke={s.color ?? "#3a3a42"} strokeWidth="1.2" />
          <text x={s.x} y={s.y + 4} textAnchor="middle" className="fill-[#d4d4d8] font-mono" fontSize="12">{s.label}</text>
        </g>
      ))}
    </svg>
  );
}
