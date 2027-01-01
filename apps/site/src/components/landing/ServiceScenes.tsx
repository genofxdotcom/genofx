/**
 * Service scenes for the bento grid. Straight, right-angled routes: a dotted base line with a glow that travels along
 * it. Each scene is a small network for its service. Motion is off under reduced motion; the routes still show.
 */
import { useId } from "react";

type Pt = [number, number];
const LINE = "#3a3a42";
const GLOW = "#C3A7FF";
const RED = "#D93A48";

function Route({ points, color = GLOW, delay = 0, dur = 3.2, id }: { points: Pt[]; color?: string; delay?: number; dur?: number; id: string }) {
  const d = points.map((p) => p.join(",")).join(" ");
  return (
    <g>
      <polyline points={d} fill="none" stroke={LINE} strokeWidth="1.1" strokeDasharray="1 5" strokeLinecap="round" strokeLinejoin="round" />
      <polyline
        points={d}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinejoin="round"
        pathLength={100}
        strokeDasharray="14 100"
        filter={`url(#${id})`}
        className="scene-glow motion-reduce:hidden"
        style={{ animationDelay: `${delay}s`, animationDuration: `${dur}s` }}
      />
    </g>
  );
}

function Node({ at, active = false }: { at: Pt; active?: boolean }) {
  return <rect x={at[0] - 3} y={at[1] - 3} width="6" height="6" rx="1" fill="#0d0d10" stroke={active ? RED : "#6E1AF4"} strokeWidth="1.2" />;
}

/** The scene frame: shared glow filter, the CSS that moves the glow, and one SVG. */
function Scene({ children, id }: { children: React.ReactNode; id: string }) {
  return (
    <svg viewBox="0 0 220 150" className="h-full w-full" aria-hidden="true">
      <style>{`
        .scene-glow { animation-name: scene-travel; animation-iteration-count: infinite; animation-timing-function: linear; }
        @keyframes scene-travel { from { stroke-dashoffset: 100; } to { stroke-dashoffset: -14; } }
      `}</style>
      <defs>
        <filter id={id} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      {children}
    </svg>
  );
}

/** Hosting: one container chain, the live route in red. */
export function HostingScene() {
  const id = useId().replace(/:/g, "");
  const a: Pt[] = [[20, 30], [110, 30], [110, 75], [200, 75]];
  const b: Pt[] = [[110, 75], [110, 120], [40, 120]];
  return (
    <Scene id={id}>
      <Route id={id} points={a} color={RED} dur={2.6} />
      <Route id={id} points={b} delay={1.1} dur={3.4} />
      {[[20, 30], [110, 30], [110, 75], [200, 75], [110, 120], [40, 120]].map((p, i) => <Node key={i} at={p as Pt} active={i === 3} />)}
    </Scene>
  );
}

/** Functions: one trigger fans out to three handlers. */
export function FunctionsScene() {
  const id = useId().replace(/:/g, "");
  return (
    <Scene id={id}>
      <Route id={id} points={[[30, 75], [90, 75], [90, 30], [190, 30]]} dur={2.8} />
      <Route id={id} points={[[90, 75], [190, 75]]} delay={0.7} dur={2.2} color={RED} />
      <Route id={id} points={[[90, 75], [90, 120], [190, 120]]} delay={1.4} dur={3} />
      {[[30, 75], [90, 75], [190, 30], [190, 75], [190, 120]].map((p, i) => <Node key={i} at={p as Pt} />)}
    </Scene>
  );
}

/** Pages: a site as a tree of sections, each linked from the root. */
export function PagesScene() {
  const id = useId().replace(/:/g, "");
  return (
    <Scene id={id}>
      <Route id={id} points={[[20, 75], [60, 75], [60, 35], [200, 35]]} dur={3.2} />
      <Route id={id} points={[[60, 75], [200, 75]]} delay={0.9} dur={2.6} />
      <Route id={id} points={[[60, 75], [60, 115], [200, 115]]} delay={1.8} dur={3.4} />
      {[[20, 75], [60, 75], [200, 35], [200, 75], [200, 115]].map((p, i) => <Node key={i} at={p as Pt} active={i === 2} />)}
    </Scene>
  );
}

/** Database: three columns of rows joined by one bus. */
export function DatabaseScene() {
  const id = useId().replace(/:/g, "");
  return (
    <Scene id={id}>
      <Route id={id} points={[[40, 20], [40, 130]]} dur={2.4} />
      <Route id={id} points={[[110, 20], [110, 130]]} delay={0.8} dur={2.4} color={RED} />
      <Route id={id} points={[[180, 20], [180, 130]]} delay={1.6} dur={2.4} />
      <Route id={id} points={[[40, 75], [110, 75], [180, 75]]} delay={2.2} dur={3} />
      {[[40, 20], [40, 130], [110, 20], [110, 130], [180, 20], [180, 130], [110, 75]].map((p, i) => <Node key={i} at={p as Pt} />)}
    </Scene>
  );
}

/** Storage: an object path with two branches to buckets. */
export function StorageScene() {
  const id = useId().replace(/:/g, "");
  return (
    <Scene id={id}>
      <Route id={id} points={[[20, 75], [120, 75]]} dur={2.6} />
      <Route id={id} points={[[120, 75], [120, 35], [200, 35]]} delay={0.9} dur={2.8} />
      <Route id={id} points={[[120, 75], [120, 120], [200, 120]]} delay={1.7} dur={2.8} color={RED} />
      {[[20, 75], [120, 75], [200, 35], [200, 120]].map((p, i) => <Node key={i} at={p as Pt} active={i === 3} />)}
    </Scene>
  );
}
