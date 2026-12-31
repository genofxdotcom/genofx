/**
 * HeroDepth — the Act-2 "components delay while the site moves" exit. As the page
 * scrolls past the hero, its content layers separate in depth: headline drifts
 * slowest (falls behind), sub/CTA faster, the platform visual fastest (climbs over
 * and blurs). Scroll-linked, compositor-only, reduced-motion = no separation.
 */
import { motion, useScroll, useTransform, useReducedMotion, type MotionValue } from "framer-motion";
import { useRef, type ReactNode } from "react";
import { createContext, useContext } from "react";

const DepthCtx = createContext<MotionValue<number> | null>(null);

/** Wraps the hero; provides scroll progress 0 (top) → 1 (hero fully left). */
export function HeroDepth({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  return (
    <div ref={ref} className={className}>
      <DepthCtx.Provider value={reduce ? null : scrollYProgress}>{children}</DepthCtx.Provider>
    </div>
  );
}

/** One depth layer inside the hero. speed 1 = normal; higher = falls further back. */
export function DepthLayer({
  children,
  depth = 1,
  blur = false,
  fade = false,
  className = "",
}: {
  children: ReactNode;
  depth?: number;    // 1 = page speed; 2.2 = strongly falls behind
  blur?: boolean;     // sharpens INTO view as you scroll (or blurs out if depth > 1.6)
  fade?: boolean;
  className?: string;
}) {
  const progress = useContext(DepthCtx);
  if (!progress) return <div className={className}>{children}</div>;
  const y = useTransform(progress, [0, 1], [0, -60 * depth]);
  const o = fade ? useTransform(progress, [0, 0.8], [1, 0]) : undefined;
  const f = blur ? useTransform(progress, [0, 1], ["blur(0px)", `blur(${Math.min(12, depth * 5)}px)`]) : undefined;
  return (
    <motion.div className={`will-change-transform ${className}`} style={{ y, opacity: o, filter: f }}>
      {children}
    </motion.div>
  );
}