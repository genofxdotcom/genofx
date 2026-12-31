/**
 * ServiceHero — the illustration band at the top of a service's LIST page (never on detail pages).
 * Abstract, generative compositions in the three brand colours (purple #3C24DB, cosmic red #FF2D55,
 * brand black) over the same grain texture as the dashboard background. Each service has its own
 * composition so the pages are recognisable without literal icons.
 */
import type { ReactNode } from 'react';

const P = '#3C24DB';   // brand purple
const R = '#FF2D55';   // cosmic red
const L = 'currentColor'; // brand black: black ink on paper, follows the text colour in dark mode

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E\")";

export type ServiceArt = 'functions' | 'pages' | 'hosting' | 'database' | 'secrets' | 'storage' | 'analytics' | 'workers' | 'kv';

/** Each composition: a viewBox 0 0 400 160 drawing. Deterministic: no randomness, so screenshots and reloads match. */
const COMPOSITIONS: Record<ServiceArt, () => ReactNode> = {
  // A grid of key cells, each holding a value: the key-value namespace, with one cell lit in purple.
  kv: () => (
    <g>
      {Array.from({ length: 6 }).map((_, r) => Array.from({ length: 8 }).map((__, c) => {
        const lit = (r * 7 + c * 3) % 11 === 0;
        return <rect key={`${r}-${c}`} x={190 + c * 24} y={14 + r * 22} width="16" height="16" rx="3" fill={lit ? P : L} fillOpacity={lit ? 1 : 0.12 + ((r + c) % 3) * 0.06} stroke="none" />;
      }))}
      <circle cx="372" cy="36" r="12" fill={R} stroke="none" />
    </g>
  ),
  // Arcs radiating from one point: requests fanning out to functions.
  functions: () => (
    <g fill="none" strokeWidth="1.2">
      {[24, 46, 70, 96, 124, 154].map((r, i) => (
        <circle key={r} cx="300" cy="80" r={r} stroke={i % 2 ? P : L} strokeOpacity={0.9 - i * 0.1} strokeDasharray={i % 3 ? '2 6' : undefined} />
      ))}
      <path d="M300 80 L300 -10 A90 90 0 0 1 390 80 Z" fill={R} fillOpacity="0.85" stroke="none" />
      <circle cx="300" cy="80" r="6" fill={P} stroke="none" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <circle key={i} cx={60 + i * 22} cy={142} r="1.6" fill={L} fillOpacity={0.5} stroke="none" />)}
    </g>
  ),
  // Stacked page sheets: sites layered on each other.
  pages: () => (
    <g>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={142 + i * 34} y={24 + i * 14} width="150" height="104" rx="10"
          fill={i === 3 ? P : i === 2 ? R : 'none'} fillOpacity={i >= 2 ? 0.9 : 0}
          stroke={i === 3 ? P : L} strokeOpacity={i === 3 ? 0 : 0.55} strokeWidth="1.1" />
      ))}
      <line x1="168" y1="60" x2="262" y2="60" stroke={L} strokeOpacity="0.5" />
      <line x1="168" y1="76" x2="242" y2="76" stroke={L} strokeOpacity="0.35" />
      <line x1="168" y1="92" x2="272" y2="92" stroke={L} strokeOpacity="0.35" />
    </g>
  ),
  // Isometric slabs: containers stacked on nodes.
  hosting: () => (
    <g strokeWidth="1">
      {[0, 1, 2].map((i) => {
        const x = 230 + i * 44, y = 62 + i * 24;
        return (
          <g key={i}>
            <polygon points={`${x},${y} ${x + 60},${y - 30} ${x + 120},${y} ${x + 60},${y + 30}`} fill={i === 1 ? R : P} fillOpacity={0.25 + i * 0.15} stroke={L} strokeOpacity="0.6" />
            <polygon points={`${x},${y} ${x + 60},${y + 30} ${x + 60},${y + 58} ${x},${y + 28}`} fill={P} fillOpacity="0.55" stroke="none" />
            <polygon points={`${x + 60},${y + 30} ${x + 120},${y} ${x + 120},${y + 28} ${x + 60},${y + 58}`} fill={L} fillOpacity="0.18" stroke="none" />
          </g>
        );
      })}
    </g>
  ),
  // Cylinders: tables as stacked discs.
  database: () => (
    <g>
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={`translate(${190 + (i % 2) * 28} ${40 + i * 24})`}>
          <ellipse cx="80" cy="0" rx="90" ry="12" fill={i % 2 ? R : P} fillOpacity={0.25 + i * 0.1} stroke={L} strokeOpacity="0.5" />
          <path d="M-10 0 V16 A90 12 0 0 0 170 16 V0" fill="none" stroke={L} strokeOpacity="0.35" />
        </g>
      ))}
    </g>
  ),
  // A key: a ring, a shaft and teeth.
  secrets: () => (
    <g fill="none" strokeWidth="1.2">
      <circle cx="268" cy="80" r="34" stroke={P} strokeWidth="2" />
      <circle cx="268" cy="80" r="14" fill={R} fillOpacity="0.9" stroke="none" />
      <line x1="302" y1="80" x2="380" y2="80" stroke={L} strokeOpacity="0.8" strokeWidth="2" />
      <line x1="356" y1="80" x2="356" y2="98" stroke={L} strokeOpacity="0.8" strokeWidth="2" />
      <line x1="372" y1="80" x2="372" y2="94" stroke={L} strokeOpacity="0.8" strokeWidth="2" />
      {[0, 1, 2, 3, 4].map((i) => <circle key={i} cx={200 + i * 30} cy={24} r={1.6} fill={P} stroke="none" />)}
    </g>
  ),
  // Folders offset in depth.
  storage: () => (
    <g strokeWidth="1.1">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${214 + i * 24} ${12 + i * 20})`}>
          <path d="M0 6 Q0 0 6 0 H40 L50 10 H110 Q116 10 116 16 V82 Q116 88 110 88 H6 Q0 88 0 82 Z" fill={i === 2 ? R : P} fillOpacity={0.2 + i * 0.18} stroke={L} strokeOpacity="0.5" />
        </g>
      ))}
    </g>
  ),
  // Bars with a curve: requests over time.
  analytics: () => (
    <g>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const h = [40, 70, 52, 96, 64, 110, 84][i];
        return <rect key={i} x={206 + i * 22} y={150 - h} width="12" height={h} rx="2" fill={i === 5 ? R : P} fillOpacity={0.35 + (i % 3) * 0.2} />;
      })}
      <path d="M206 96 C 240 40, 270 120, 310 70 S 370 50, 384 30" fill="none" stroke={L} strokeOpacity="0.75" strokeWidth="1.4" />
    </g>
  ),
  // Nodes joined by lines: workers talking through bindings.
  workers: () => (
    <g fill="none" strokeWidth="1.1">
      {[[240, 40], [330, 36], [270, 104], [364, 96], [310, 140]].map(([x, y], i) => (
        <g key={i}>
          {i < 4 && <line x1={x} y1={y} x2={[330, 364, 310, 240][i]} y2={[36, 96, 140, 40][i]} stroke={L} strokeOpacity="0.4" />}
          <circle cx={x} cy={y} r={i === 2 ? 9 : 6} fill={i === 2 ? R : P} fillOpacity={i === 2 ? 0.9 : 0.55} stroke={L} strokeOpacity="0.35" />
        </g>
      ))}
      <circle cx="310" cy="80" r="46" stroke={P} strokeOpacity="0.4" strokeDasharray="3 5" />
    </g>
  ),
};

export const SERVICE_FACTS: Partial<Record<ServiceArt, { tagline: string; facts: string[] }>> = {
  functions: { tagline: 'Serverless code from your repository', facts: ['Git builds', 'Bindings', 'Crons'] },
  pages: { tagline: 'Static sites, live in seconds', facts: ['Git or upload', 'Preview URLs'] },
  hosting: { tagline: 'Containers from any repository', facts: ['Any framework', 'Docker images'] },
  database: { tagline: 'JSON documents for your apps', facts: ['Read from functions', 'Collections'] },
  secrets: { tagline: 'Encrypted values, per-resource access', facts: ['Encrypted', 'Per-resource'] },
  storage: { tagline: 'Object storage for apps and assets', facts: ['Buckets', 'Backups'] },
  workers: { tagline: 'Deployed Workers and their bindings', facts: ['Bindings', 'Versions'] },
  analytics: { tagline: 'Requests and usage over time', facts: ['Per service', 'Per day'] },
  kv: { tagline: 'Key-value storage for Workers and functions', facts: ['Namespaces', 'Expiry'] },
};

export function ServiceHero({ art, title, className = '' }: { art: ServiceArt; title: string; className?: string }) {
  const info = SERVICE_FACTS[art];
  return (
    <div className={`relative h-36 overflow-hidden rounded-2xl bg-card/40 ring-1 ring-border/60 md:h-40 ${className}`} role="img" aria-label={`${title} illustration`}>
      {/* paper grain, the same texture as the dashboard background */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.22] mix-blend-multiply dark:mix-blend-screen" style={{ backgroundImage: GRAIN }} />
      {/* full-width dot matrix, fading out towards the art (fills the band, never empty) */}
      <svg aria-hidden className="absolute inset-0 h-full w-full">
        <defs>
          <pattern id={`dots-${art}`} width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.1" fill={P} />
          </pattern>
          <linearGradient id={`fade-${art}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="white" stopOpacity="0.35" />
            <stop offset="0.6" stopColor="white" stopOpacity="0.12" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={`mask-${art}`}><rect width="100%" height="100%" fill={`url(#fade-${art})`} /></mask>
        </defs>
        <rect width="100%" height="100%" fill={`url(#dots-${art})`} opacity="0.5" mask={`url(#mask-${art})`} />
      </svg>
      {/* the illustration, right-aligned and shown whole (no cropping) */}
      <svg aria-hidden viewBox="0 0 400 160" preserveAspectRatio="xMaxYMid meet" className="absolute inset-y-0 right-0 hidden h-full w-[62%] text-foreground md:block">
        {COMPOSITIONS[art]()}
      </svg>
      {/* service wordmark, left: the name large, one line of what it is, and the facts */}
      <div className="absolute inset-y-0 left-0 flex max-w-[56%] flex-col justify-center gap-2 pl-6 md:max-w-[40%]">
        <p className="text-3xl font-semibold leading-none  text-foreground md:text-4xl">{title}</p>
        {info && <p className="text-sm text-muted-foreground">{info.tagline}</p>}
        {info && (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {info.facts.map((f) => (
              <li key={f} className="rounded-md bg-muted/50 px-2 py-0.5 text-xs text-foreground/80 ring-1 ring-border/60">{f}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
