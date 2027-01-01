import { useEffect, useRef, useState, type RefObject } from "react";
import { LAND_DOTS } from "./land-dots";

/**
 * The hosting regions on a dotted world map. The globe is large and sits mostly past the right edge of the page:
 * only its left third is visible, and it keeps turning while it is in view. The regions are the nine in the hosting
 * catalogue (config/hostingRegions.js); Mumbai is the one live region today.
 */
const REGIONS: { name: string; lat: number; lon: number; live?: boolean }[] = [
  { name: "Mumbai", lat: 19.08, lon: 72.88, live: true },
  { name: "N. Virginia", lat: 39.04, lon: -77.49 },
  { name: "Oregon", lat: 45.84, lon: -119.7 },
  { name: "Dublin", lat: 53.35, lon: -6.26 },
  { name: "London", lat: 51.51, lon: -0.13 },
  { name: "Frankfurt", lat: 50.11, lon: 8.68 },
  { name: "Singapore", lat: 1.35, lon: 103.82 },
  { name: "Tokyo", lat: 35.68, lon: 139.69 },
  { name: "São Paulo", lat: -23.55, lon: -46.63 },
];
const LOCATIONS = REGIONS.length; // the catalogue: 9 regions

const TILT = 18 * (Math.PI / 180); // the view looks slightly down on the north pole
const DEG = Math.PI / 180;

function useCountUp(target: number, run: boolean) {
  const [n, setN] = useState(run ? 0 : target);
  useEffect(() => {
    if (!run) return;
    let raf = 0;
    const start = performance.now();
    const dur = 1400;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      setN(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run]);
  return n;
}

function useInView(ref: RefObject<Element>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return seen;
}

/** Orthographic projection of (lat, lon) for a globe turned to longitude `rot`. Returns null on the far side. */
function project(lat: number, lon: number, rot: number): { x: number; y: number; depth: number } | null {
  const phi = lat * DEG;
  const dl = lon * DEG - rot;
  const cosc = Math.sin(TILT) * Math.sin(phi) + Math.cos(TILT) * Math.cos(phi) * Math.cos(dl);
  if (cosc <= 0) return null;
  const x = Math.cos(phi) * Math.sin(dl);
  const y = Math.cos(TILT) * Math.sin(phi) - Math.sin(TILT) * Math.cos(phi) * Math.cos(dl);
  return { x, y, depth: cosc };
}

function GlobeCanvas({ play, size }: { play: boolean; size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = size * dpr;
    c.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = size / 2 - 2;
    const cx = size / 2, cy = size / 2;
    let rot = 30; // start over the Indian Ocean, so Mumbai shows first
    let raf = 0;

    const draw = (t: number) => {
      ctx.clearRect(0, 0, size, size);
      // the rim of the sphere
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(195,167,255,0.18)"; ctx.lineWidth = 1; ctx.stroke();
      // land as dots, brighter at the centre of the view
      for (const [lat, lon] of LAND_DOTS) {
        const p = project(lat, lon, rot * DEG);
        if (!p) continue;
        const a = 0.18 + 0.55 * p.depth;
        ctx.beginPath();
        ctx.arc(cx + R * p.x, cy - R * p.y, 1.15, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(195,167,255,${a.toFixed(3)})`;
        ctx.fill();
      }
      // regions in red, with a pulse on the live one
      REGIONS.forEach((r, i) => {
        const p = project(r.lat, r.lon, rot * DEG);
        if (!p) return;
        const x = cx + R * p.x, y = cy - R * p.y;
        const pulse = (Math.sin(t / 600 + i) + 1) / 2;
        ctx.beginPath(); ctx.arc(x, y, 5 + pulse * 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(217,58,72,${(0.15 + 0.15 * pulse).toFixed(3)})`; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r.live ? 3.6 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = "#D93A48"; ctx.fill();
      });
      if (!reduce && play) {
        rot = (rot + 0.12) % 360;
        raf = requestAnimationFrame(draw);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [play, size]);

  return <canvas ref={canvas} style={{ width: size, height: size }} className="block" aria-hidden="true" />;
}

/**
 * The section: the count on the left, and the globe in a full-width band. The globe is positioned so two-thirds of it
 * falls past the right edge of the screen.
 */
export function EdgeSection() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const count = useCountUp(LOCATIONS, seen);
  const [size, setSize] = useState(640);
  useEffect(() => {
    const on = () => setSize(window.innerWidth < 768 ? 420 : 640);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return (
    <div ref={ref} className="relative left-1/2 w-screen -translate-x-1/2 overflow-hidden" style={{ minHeight: size + 48 }}>
      <div className="relative z-10 mx-auto flex max-w-[1080px] min-h-[360px] flex-col justify-center px-5 py-16 md:px-8">
        <p className="font-mono text-sm text-muted-foreground">Edge locations</p>
        <p className="mt-2 font-semibold leading-none tabular-nums text-[clamp(6rem,16vw,14rem)]">{count}</p>
        <p className="mt-4 max-w-md text-sm text-muted-foreground">Regions in the hosting catalogue. You choose the region for each app. Only one is live today.</p>
      </div>
      {/* 2/3 of the globe sits past the right edge: the centre is at the edge plus a sixth of its diameter */}
      <div className="pointer-events-none absolute inset-y-0 w-full" aria-hidden="true">
        <div className="absolute top-1/2 -translate-y-1/2" style={{ left: `calc(100% - ${size / 3}px)` }}>
          <GlobeCanvas play={seen} size={size} />
        </div>
      </div>
    </div>
  );
}
