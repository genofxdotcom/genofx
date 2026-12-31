/**
 * VenomThreads — EXPERIMENTAL decorative background for the lumina site.
 *
 * One fixed full-viewport SVG layer of soft needle-thin cosmic-red threads at random
 * angles / lengths / positions, each tapering (wider in places, thinner in others),
 * with a faint metallic shine drifting along some. The whole layer drifts slowly and
 * reacts a little to the mouse (gentle parallax) for life.
 *
 * It sits at z-0 (NOT -z-10) so it shows ABOVE the pitch-black body but behind page
 * content (page wrappers must be bg-transparent + relative z-10). pointer-events-none,
 * edge-masked, md+ only, disabled under prefers-reduced-motion. Self-contained and
 * trivial to remove: delete this file + its mount in App.tsx.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';

const COSMIC = '#FF2D55';

function rng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

interface T { d: string; width: number; opacity: number; shine: boolean; dur: number; delay: number; depth: number; big: boolean; }

function build(count: number): T[] {
  const rand = rng(1337);
  const out: T[] = [];
  for (let i = 0; i < count; i++) {
    const big = i < 6;                                  // a few huge, soft, long strands for depth
    const x0 = rand() * 1000;
    const y0 = rand() * 1000;
    const angle = rand() * Math.PI * 2;
    const len = (big ? 700 : 280) + rand() * (big ? 700 : 620);
    const bow = (rand() - 0.5) * (big ? 520 : 360);
    const x1 = x0 + Math.cos(angle) * len;
    const y1 = y0 + Math.sin(angle) * len;
    const mx = (x0 + x1) / 2 + Math.cos(angle + Math.PI / 2) * bow;
    const my = (y0 + y1) / 2 + Math.sin(angle + Math.PI / 2) * bow;
    out.push({
      d: `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      // px widths (non-scaling-stroke): thick strands 8-15px, regular threads 2.5-7px
      width: big ? 8 + rand() * 7 : 2.5 + rand() * 4.5,
      opacity: big ? 0.16 + rand() * 0.14 : 0.4 + rand() * 0.45,
      shine: big ? false : rand() > 0.35,
      dur: 5 + rand() * 6,
      delay: rand() * 5,
      depth: 0.3 + rand() * 1.0,
      big,
    });
  }
  return out;
}

export default function VenomThreads() {
  const reduce = useReducedMotion();
  const threads = useMemo(() => build(18), []);
  const layerRef = useRef<HTMLDivElement>(null);
  const raf = useRef<number>();

  // Gentle mouse parallax — moves the layer with a GPU transform only (no repaint).
  useEffect(() => {
    if (reduce) return;
    let tx = 0, ty = 0, cx = 0, cy = 0, moving = false;
    const onMove = (e: MouseEvent) => {
      tx = (e.clientX / window.innerWidth - 0.5) * 24;
      ty = (e.clientY / window.innerHeight - 0.5) * 24;
      if (!moving) { moving = true; raf.current = requestAnimationFrame(tick); }
    };
    const tick = () => {
      cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
      if (layerRef.current) layerRef.current.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
      // stop the loop once settled, so an idle page does zero work per frame
      if (Math.abs(tx - cx) > 0.05 || Math.abs(ty - cy) > 0.05) raf.current = requestAnimationFrame(tick); else moving = false;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => { window.removeEventListener('mousemove', onMove); if (raf.current) cancelAnimationFrame(raf.current); };
  }, [reduce]);

  if (reduce) return null;

  // Threads are painted ONCE as a static image (no SMIL <animate>, no live SVG DOM, no CSS mask —
  // all three were measured as full-viewport repaints per frame). Two copies of the same thread
  // image are used: a base layer, and a brighter "shine" copy revealed by a soft spotlight that only
  // ever changes its transform (compositor-only, zero repaint).
  const mk = (gain: number, w: number) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1000 1000' preserveAspectRatio='none'>${threads
    .map(t => `<path d='${t.d}' fill='none' stroke='${gain > 1 ? '#ffc2d0' : COSMIC}' stroke-width='${(t.width * w).toFixed(2)}' stroke-linecap='round' opacity='${Math.min(1, (t.big ? t.opacity * 0.7 : t.opacity) * gain).toFixed(2)}'/>`).join('')}</svg>`)}")`;
  const base = useMemo(() => mk(1, 0.62), [threads]);

  return (
    <div
      ref={layerRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ backgroundImage: base, backgroundSize: '100% 100%', contain: 'strict', opacity: 0.3 }}
    >
      {/* cheap moving glint: a blurred-looking radial highlight, transform-animated only */}
      <div className="vt-shine absolute top-0 h-full w-[38%] mix-blend-screen" />
    </div>
  );
}
