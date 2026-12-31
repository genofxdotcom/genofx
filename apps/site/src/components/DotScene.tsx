/**
 * DotScene — dot-matrix illustration with REAL pseudo-3D shading.
 *
 * v5 engine — the 3D comes from three classic techniques, none of which are
 * a global gradient:
 *
 *   1. PSEUDO-NORMALS from the mask: each dot samples its 8 neighbors; the
 *      directions where the shape is MISSING form an outward vector, so the
 *      inward normal is known per dot. Surfaces facing the top-left light are
 *      lit; surfaces angled away fall to shadow — tubes read as tubes, balls
 *      as balls. Interior dots fall back to position-based light.
 *   2. TONE-SIZE COUPLING (halftone): brighter dots are LARGER, shadow dots
 *      smaller — tone and size encode the same information, like print.
 *   3. DOT GHOST SHADOW: the entire shape is drawn once more, offset toward
 *      the shadow side in dark ink at low alpha — a cast shadow made of the
 *      same dots (plus a specular push toward white on the brightest rim).
 *
 * Technique references: halftone (dot size = tone), stippling (unstippled
 * center highlights), manga screentone (terminator band + ambient bounce).
 */
import { useEffect, useRef } from 'react';
import { SCENES } from './dotScenes';

const LX = -0.707, LY = -0.707; // light from top-left

export function DotScene({ scene, className, k }: { scene: string; className?: string; k?: number }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const def = SCENES[scene] || SCENES.seed;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth, h = wrap.clientHeight;
      if (!w || !h) return;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';

      // paint the scene, build a full-resolution palette-id map
      const off = document.createElement('canvas');
      off.width = w; off.height = h;
      const oc = off.getContext('2d')!;
      def.draw(oc, w, h, 0.5, 0.5, k || 210);
      const img = oc.getImageData(0, 0, w, h).data;
      const idMap = new Uint8Array(w * h);
      let minX = w, minY = h, maxX = 0, maxY = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = img[i], g = img[i + 1], b = img[i + 2];
          if (r + g + b < 24) continue;
          let best = 0, bd = 1e9;
          for (let p = 1; p < def.pal.length; p++) {
            const [pr, pg, pb] = def.pal[p].c;
            const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
            if (d < bd) { bd = d; best = p; }
          }
          if (bd < 3600) {
            idMap[y * w + x] = best;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
      }
      const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
      const idAt = (x: number, y: number): number => {
        const px = Math.round(x), py = Math.round(y);
        if (px < 0 || py < 0 || px >= w || py >= h) return 0;
        return idMap[py * w + px];
      };

      // 8-neighborhood sampling for pseudo-normals
      const DIRS: [number, number][] = [[1,0],[-1,0],[0,1],[0,-1],[0.7,0.7],[-0.7,0.7],[0.7,-0.7],[-0.7,-0.7]];
      const sample = (x: number, y: number, r: number, id: number) => {
        let mx = 0, my = 0, hit = 0;
        for (const [dx, dy] of DIRS) {
          if (idAt(x + dx * r, y + dy * r) === id && idAt(x + dx * r, y + dy * r) !== 0) hit++;
          else { mx += dx; my += dy; }
        }
        return { mx, my, hit };
      };

      type D = { x: number; y: number; r: number; id: number; b: number };
      const dots: D[] = [];
      const push = (x: number, y: number, r: number) => {
        const id = idAt(x, y);
        if (!id) return;
        const { mx, my, hit } = sample(x, y, 4.5, id);
        let nx = -mx, ny = -my;               // inward normal
        let b: number;
        if (hit === 8) {
          // deep interior: no local curvature — fall back to position light
          const tx = (x - minX) / spanX, ty = (y - minY) / spanY;
          b = 0.62 - 0.30 * (tx + ty) / 2;    // top-left bright → bottom-right dim
        } else {
          const len = Math.hypot(nx, ny) || 1;
          nx /= len; ny /= len;
          b = 0.30 + 0.68 * Math.max(0, nx * LX + ny * LY);
          // ambient bounce: bottom-facing rims catch ground light (manga sliver)
          if (ny < -0.5) b = Math.min(1, b + 0.14);
        }
        dots.push({ x, y, r: r * (0.82 + 0.34 * b), id, b }); // tone-size coupling
      };

      // EVEN lattice
      for (let y = 3; y < h; y += 6) {
        for (let x = 3; x < w; x += 6) {
          push(x, y, 2.5);
          push(x + 3, y + 3, 1.5);
        }
      }
      for (let y = 1.5; y < h; y += 3) {
        for (let x = 1.5; x < w; x += 3) {
          push(x, y, 1.0);
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // PASS 1 — dot ghost shadow: the whole shape, offset to the shadow side,
      // drawn in dark ink at low alpha. Visible only OUTSIDE the shape = a cast shadow.
      const GX = 6, GY = 8;
      for (const d of dots) {
        if (idAt(d.x + GX, d.y + GY) === d.id) continue; // hidden under the shape
        ctx.beginPath();
        ctx.arc(d.x + GX, d.y + GY, d.r * 0.92, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8, 6, 16, 0.22)';
        ctx.fill();
      }

      // PASS 2 — the lit surface
      for (const d of dots) {
        const sw = def.pal[d.id];
        let m = 0.35 + 0.75 * d.b;                       // brightness multiplier
        let alpha = Math.min(1, sw.a * (0.35 + 0.65 * d.b));
        let [r, g, b] = sw.c;
        // specular: brightest rim dots push toward white (the stippled highlight)
        if (d.b > 0.88) {
          const s = (d.b - 0.88) * 6;
          r += (255 - r) * s; g += (255 - g) * s; b += (255 - b) * s;
        }
        r *= m; g *= m; b *= m;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0},${alpha.toFixed(3)})`;
        ctx.fill();
      }
    };

    render();
    const ro = new ResizeObserver(render);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [scene, k]);

  return (
    <div ref={wrapRef} className={`dot-scene pointer-events-none ${className || ''}`} aria-hidden>
      <canvas ref={canvasRef} className="block" />
    </div>
  );
}
