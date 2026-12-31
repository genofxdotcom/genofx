/**
 * ParticleField — dot-by-dot picture made of texture. A photo (or any image) is
 * sampled on a grid; each dot takes its pixel's color+size and is tied to its home
 * cell by a spring. Dots assemble on load, the pointer pushes them aside, a click
 * sends a shockwave. Dep-free canvas port of the award-winning "particle image"
 * technique (Wensity/Beamline pattern), tuned for the GenofX hero:
 * mono mode paints dots with --gx accents so the field can be pure light.
 *
 * Physics on typed arrays, one rAF loop, parks when still. Reduced-motion: dots at home.
 */
import { useEffect, useRef } from "react";

type Props = {
  imageUrl: string;
  alt?: string;
  gap?: number;              // grid pitch in CSS px (smaller = sharper)
  monoColor?: string | null; // null = keep pixel colors; string = paint all dots that color
  dotScale?: number;         // dot diameter as share of pitch at full brightness
  threshold?: number;        // cells darker than this (0-1) get no dot
  repelRadius?: number;      // pointer push radius in CSS px
  stiffness?: number;       // spring pull home per frame
  friction?: number;         // velocity kept per frame
  heat?: number;             // brightening of displaced dots (0-1)
  intro?: boolean;           // fly dots in from scatter
  burst?: boolean;           // click sends shockwave
  className?: string;
};

export function ParticleField({
  imageUrl,
  alt,
  gap = 7,
  monoColor = null,
  dotScale = 0.9,
  threshold = 0.05,
  repelRadius = 130,
  stiffness = 0.055,
  friction = 0.86,
  heat = 0.55,
  intro = true,
  burst = true,
  className = "",
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduceRef = useRef(
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const wrap = canvas.parentElement as HTMLElement;
    let raf = 0, running = false, idleFrames = 0;
    let W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    let cols = 0, rows = 0;
    // typed arrays: home x/y, current x/y, vx/vy, size, r/g/b
    let hx = new Float32Array(0), hy = new Float32Array(0);
    let px = new Float32Array(0), py = new Float32Array(0);
    let vx = new Float32Array(0), vy = new Float32Array(0);
    let ds = new Float32Array(0);
    let cr = new Uint8Array(0), cg = new Uint8Array(0), cb = new Uint8Array(0);
    let pointer = { x: -9999, y: -9999, active: false };
    let mono: string | null = monoColor;

    function draw() {
      ctx.clearRect(0, 0, W * dpr, H * dpr);
      const g = gap * dpr;
      const baseR = g * dotScale * 0.5;
      let still = true;
      for (let i = 0; i < ds.length; i++) {
        if (ds[i] <= 0) continue;
        const x = px[i] * dpr, y = py[i] * dpr;
        // pointer repulsion
        if (pointer.active) {
          const dx = px[i] - pointer.x, dy = py[i] - pointer.y;
          const d2 = dx * dx + dy * dy;
          const R = repelRadius;
          if (d2 < R * R && d2 > 0.01) {
            const d = Math.sqrt(d2);
            const f = (1 - d / R) * 1.6;
            vx[i] += (dx / d) * f; vy[i] += (dy / d) * f;
          }
        }
        // spring home
        vx[i] += (hx[i] - px[i]) * stiffness;
        vy[i] += (hy[i] - py[i]) * stiffness;
        vx[i] *= friction; vy[i] *= friction;
        px[i] += vx[i]; py[i] += vy[i];
        if (Math.abs(vx[i]) > 0.01 || Math.abs(vy[i]) > 0.01) still = false;
        const disp = Math.min(1, Math.hypot(px[i] - hx[i], py[i] - hy[i]) / (repelRadius * 0.5));
        const bright = 1 + disp * heat;
        const r = Math.max(0.4, baseR * ds[i] * bright);
        ctx.fillStyle = mono ? mono : `rgb(${cr[i]},${cg[i]},${cb[i]})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      idleFrames = still ? idleFrames + 1 : 0;
      if (idleFrames > 6) { running = false; return; } // park
      raf = requestAnimationFrame(draw);
    }
    function kick() { if (!running) { running = true; idleFrames = 0; raf = requestAnimationFrame(draw); } }

    function shockwave(sx: number, sy: number) {
      const R = repelRadius * 2.6;
      for (let i = 0; i < ds.length; i++) {
        if (ds[i] <= 0) continue;
        const dx = px[i] - sx, dy = py[i] - sy;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d < R) {
          const f = (1 - d / R) * 14;
          vx[i] += (dx / d) * f; vy[i] += (dy / d) * f;
        }
      }
      kick();
    }

    function build() {
      W = wrap.clientWidth; H = wrap.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = W * dpr; canvas.height = H * dpr;
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      cols = Math.ceil(W / gap); rows = Math.ceil(H / gap);
      const n = cols * rows;
      hx = new Float32Array(n); hy = new Float32Array(n);
      px = new Float32Array(n); py = new Float32Array(n);
      vx = new Float32Array(n); vy = new Float32Array(n);
      ds = new Float32Array(n);
      cr = new Uint8Array(n); cg = new Uint8Array(n); cb = new Uint8Array(n);
      // draw image to a tiny offscreen to sample
      const off = document.createElement("canvas");
      off.width = cols; off.height = rows;
      const octx = off.getContext("2d")!;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        // cover-fit the image into the sampling grid
        const s = Math.max(cols / img.width, rows / img.height);
        octx.drawImage(img, (cols - img.width * s) / 2, (rows - img.height * s) / 2, img.width * s, img.height * s);
        const data = octx.getImageData(0, 0, cols, rows).data;
        let i = 0;
        for (let gy = 0; gy < rows; gy++) {
          for (let gx = 0; gx < cols; gx++) {
            const p = (gy * cols + gx) * 4;
            const lum = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
            const idx = i++;
            hx[idx] = hy[idx] = 0; // set below
            px[idx] = intro && !reduceRef.current ? Math.random() * W : (gx + 0.5) * gap;
            py[idx] = intro && !reduceRef.current ? Math.random() * H : (gy + 0.5) * gap;
            vx[idx] = vy[idx] = 0;
            ds[idx] = lum > threshold ? Math.max(0.15, lum) : 0;
            cr[idx] = data[p]; cg[idx] = data[p + 1]; cb[idx] = data[p + 2];
          }
        }
        i = 0;
        for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) { hx[i] = (gx + 0.5) * gap; hy[i] = (gy + 0.5) * gap; i++; }
        if (reduceRef.current) {
          // dots at home, one static paint
          px.set(hx); py.set(hy);
          running = true; draw(); running = false;
        } else kick();
      };
      img.src = imageUrl;
    }

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top, active: true };
      if (!reduceRef.current) kick();
    };
    const onLeave = () => { pointer.active = false; kick(); };
    const onClick = (e: MouseEvent) => {
      if (!burst || reduceRef.current) return;
      const rect = canvas.getBoundingClientRect();
      shockwave(e.clientX - rect.left, e.clientY - rect.top);
    };
    const onResize = () => build();

    build();
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
      window.removeEventListener("resize", onResize);
    };
  }, [imageUrl, gap, monoColor, dotScale, threshold, repelRadius, stiffness, friction, heat, intro, burst]);

  const positioned = /absolute|fixed/.test(className); // caller positions it — don't force `relative` on top (conflict = zero height)
  return (
    <div className={`${positioned ? "" : "relative "}overflow-hidden ${className}`}>
      <canvas ref={canvasRef} className="absolute inset-0" role="img" aria-label={alt || ""} />
    </div>
  );
}