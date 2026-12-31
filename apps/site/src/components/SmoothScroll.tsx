/**
 * SmoothScroll — Lenis buttery scroll, driven by Motion's frame loop (the exact
 * Thorgal/GSAP-Vault pattern: one rAF owner, everything in sync). Reduced-motion
 * and touch devices keep native scrolling. Wraps the whole app in main.tsx.
 */
import { useEffect } from "react";
import { useReducedMotion } from "framer-motion";

export function SmoothScroll({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    if (window.matchMedia("(pointer: coarse)").matches) return; // keep native touch feel
    let lenis: import("lenis").default | null = null;
    let frame = 0;
    let cancelled = false;
    import("lenis").then(({ default: Lenis }) => {
      if (cancelled) return;
      lenis = new Lenis({ duration: 1.05, smoothWheel: true, autoRaf: false });
      const raf = (time: number) => {
        lenis?.raf(time);
        frame = requestAnimationFrame(raf);
      };
      frame = requestAnimationFrame(raf);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      lenis?.destroy();
    };
  }, [reduce]);
  return <>{children}</>;
}