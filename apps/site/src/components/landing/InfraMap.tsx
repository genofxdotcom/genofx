import { useEffect, useState } from "react";

/**
 * The platform as one connected environment: five services around the GenofX core.
 * Traffic packets travel the paths; Hosting is the live node (cosmic red). Motion is skipped when the
 * visitor asks for reduced motion; the static map still shows every connection.
 */
const NODES = [
  { id: "hosting", label: "Hosting", x: 96, y: 86, live: true },
  { id: "functions", label: "Functions", x: 464, y: 86 },
  { id: "pages", label: "Pages", x: 96, y: 274 },
  { id: "database", label: "Database", x: 464, y: 274 },
  { id: "storage", label: "Storage", x: 280, y: 330 },
];
const CORE = { x: 280, y: 180 };

function usePrefersMotion() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const sync = () => setOk(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  return ok;
}

export function InfraMap({ className = "" }: { className?: string }) {
  const animate = usePrefersMotion();
  const path = (n: { x: number; y: number }) => {
    const mx = (n.x + CORE.x) / 2;
    const my = (n.y + CORE.y) / 2 - 24;
    return `M${n.x},${n.y} Q${mx},${my} ${CORE.x},${CORE.y}`;
  };
  return (
    <svg viewBox="0 0 560 400" className={`h-auto w-full ${className}`} role="img" aria-label="GenofX services connected to one platform core">
      <defs>
        <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#6E1AF4" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#6E1AF4" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={CORE.x} cy={CORE.y} r="90" fill="url(#core-glow)" />
      {NODES.map((n) => (
        <path key={`p-${n.id}`} d={path(n)} fill="none" stroke={n.live ? "#D93A48" : "#6E1AF4"} strokeOpacity={n.live ? 0.9 : 0.45} strokeWidth="1.25" />
      ))}
      {animate &&
        NODES.map((n, i) => (
          <circle key={`k-${n.id}`} r="3.5" fill={n.live ? "#D93A48" : "#C3A7FF"}>
            <animateMotion dur={`${2.6 + (i % 3) * 0.5}s`} repeatCount="indefinite" begin={`${i * 0.45}s`} path={path(n)} keyPoints="0;1" keyTimes="0;1" calcMode="linear" />
          </circle>
        ))}
      <circle cx={CORE.x} cy={CORE.y} r="26" fill="#0b0b0e" stroke="#6E1AF4" strokeWidth="1.5" />
      <text x={CORE.x} y={CORE.y + 4} textAnchor="middle" className="fill-[#f4f4f5] font-mono" fontSize="12">GenofX</text>
      {NODES.map((n) => (
        <g key={n.id}>
          <rect x={n.x - 52} y={n.y - 17} width="104" height="34" rx="4" fill="#111114" stroke={n.live ? "#D93A48" : "#2a2a2e"} />
          {n.live && animate && <rect x={n.x - 52} y={n.y - 17} width="104" height="34" rx="4" fill="none" stroke="#D93A48" strokeOpacity="0.5">
            <animate attributeName="stroke-opacity" values="0.6;0;0.6" dur="2.4s" repeatCount="indefinite" />
          </rect>}
          <text x={n.x} y={n.y + 4} textAnchor="middle" className="fill-[#e4e4e7] font-mono" fontSize="12">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}
