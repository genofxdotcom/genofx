/**
 * Parallax — the "components delay while the site moves" layer. Motion-native
 * port of the GSAP data-speed pattern: each layer travels `(1 - speed) × distance`
 * of scroll, optional blur/opacity/scale, all compositor-only. Reduced-motion:
 * layers render static (no listeners, no transforms).
 */
import { motion, useScroll, useTransform, useReducedMotion, type MotionValue } from "framer-motion";
import { useRef, type ReactNode, type CSSProperties } from "react";

export function ParallaxScene({
  children,
  className = "",
  distance = 260,
  style,
}: {
  children: ReactNode;
  className?: string;
  distance?: number; // total px of layer travel at speed 0
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  if (reduce) return <div ref={ref} className={className} style={style}>{children}</div>;
  return (
    <div ref={ref} className={`relative overflow-clip ${className}`} style={style}>
      <ParallaxCtx.Provider value={{ scrollYProgress, distance }}>
        {children}
      </ParallaxCtx.Provider>
    </div>
  );
}

import { createContext, useContext } from "react";
const ParallaxCtx = createContext<{ scrollYProgress: MotionValue<number>; distance: number } | null>(null);

export function ParallaxLayer({
  children,
  speed = 1,
  className = "",
  blur,
  opacity,
  scale,
  style,
}: {
  children: ReactNode;
  speed?: number;      // 1 = normal, 0.5 = half speed (falls behind), 1.7 = faster (climbs over)
  className?: string;
  blur?: number;       // starting blur px (sharpens as it enters)
  opacity?: number;    // starting opacity 0-1
  scale?: number;
  style?: CSSProperties;
}) {
  const ctx = useContext(ParallaxCtx);
  const reduce = useReducedMotion();
  if (reduce || !ctx) return <div className={`absolute inset-0 ${className}`} style={style}>{children}</div>;
  const travel = (1 - speed) * ctx.distance;
  const y = useTransform(ctx.scrollYProgress, [0, 1], [0, travel]);
  const filter = blur
    ? useTransform(ctx.scrollYProgress, [0, 0.7], [`blur(${blur}px)`, "blur(0px)"])
    : undefined;
  const o = opacity !== undefined
    ? useTransform(ctx.scrollYProgress, [0, 0.8], [opacity, 1])
    : undefined;
  const s = scale
    ? useTransform(ctx.scrollYProgress, [0, 1], [scale, 1])
    : undefined;
  return (
    <motion.div
      className={`absolute inset-0 will-change-transform ${className}`}
      style={{ y, filter, opacity: o, scale: s, ...style }}
    >
      {children}
    </motion.div>
  );
}