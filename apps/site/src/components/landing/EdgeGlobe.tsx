import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * A wireframe globe drawn on canvas, filling the right quarter of the section. The counter on the left scales
 * up to the number of edge locations. Reduced motion: the globe is drawn once, and the counter shows the final value.
 */
const LOCATIONS = 9; // hosting regions in the catalogue (config/hostingRegions.js)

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
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return seen;
}

function EdgeGlobe({ play }: { play: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    let rot = 0;
    const size = () => {
      const r = c.getBoundingClientRect();
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight;
      const R = Math.min(w, h) * 0.46, cx = w / 2, cy = h / 2;
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (let lat = -60; lat <= 60; lat += 20) {
        const y = cy + R * Math.sin((lat * Math.PI) / 180);
        const rr = R * Math.cos((lat * Math.PI) / 180);
        ctx.beginPath(); ctx.ellipse(cx, y, rr, rr * 0.18, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(195,167,255,0.16)"; ctx.stroke();
      }
      for (let lon = 0; lon < 180; lon += 20) {
        const a = ((lon + rot) * Math.PI) / 180;
        ctx.beginPath(); ctx.ellipse(cx, cy, R * Math.abs(Math.cos(a)), R, 0, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(195,167,255,0.12)"; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(110,26,244,0.7)"; ctx.stroke();
      // one live location in cosmic red, facing the viewer
      const lx = cx + R * 0.35 * Math.cos((rot * Math.PI) / 180), ly = cy - R * 0.22;
      ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, Math.PI * 2); ctx.fillStyle = "#D93A48"; ctx.fill();
      if (!reduce && play) { rot = (rot + 0.25) % 360; raf = requestAnimationFrame(draw); }
    };
    draw();
    // Resizing clears the canvas; redraw straight away so the globe never goes blank.
    const onResize = () => { size(); draw(); };
    window.addEventListener("resize", onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", onResize); };
  }, [reduce, play]);

  return (
    <div className="relative h-[320px] w-full overflow-hidden md:h-[420px]">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
    </div>
  );
}

/** Section: count on the left, globe on the right quarter. One shared in-view trigger drives both. */
export function EdgeSection() {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref);
  const count = useCountUp(LOCATIONS, seen);
  return (
    <section ref={ref} className="grid items-center gap-8 md:grid-cols-[3fr_1fr]">
      <div>
        <p className="font-mono text-sm text-muted-foreground">Edge locations</p>
        <p className="mt-2 font-semibold leading-none tabular-nums text-[clamp(6rem,16vw,14rem)]">{count}</p>
        <p className="mt-4 max-w-md text-sm text-muted-foreground">Regions in the hosting catalogue. You choose the region for each app. Only one is live today.</p>
      </div>
      <EdgeGlobe play={seen} />
    </section>
  );
}
