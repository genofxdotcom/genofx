/**
 * ThreadRiver — the red thread flowing down the page as a drawn SVG path.
 * Scroll-linked: the thread draws itself (stroke-dashoffset follows page progress),
 * like a river being traced through the valley of the page. Fixed to one side,
 * pointer-events none, reduced-motion renders it fully drawn (static).
 */
import { motion, useScroll, useTransform, useReducedMotion } from "framer-motion";

export function ThreadRiver({
  className = "",
  color = "var(--cosmic, #FF2D55)",
  width = 1.5,
  opacity = 0.5,
}: {
  className?: string;
  color?: string;
  width?: number;
  opacity?: number;
}) {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll(); // whole page — the river grows with the journey
  const draw = useTransform(scrollYProgress, [0, 1], [0.05, 1]);
  const path = "M10,0 C60,120 -40,260 30,400 C100,540 -20,700 40,860 C90,990 10,1120 20,1200";
  const pathLength = 1260; // close to real length; dasharray uses viewBox units
  if (reduce) {
    return (
      <svg aria-hidden className={`pointer-events-none ${className}`} viewBox="0 0 40 1200" preserveAspectRatio="none">
        <path d={path} fill="none" stroke={color} strokeWidth={width} opacity={opacity} />
      </svg>
    );
  }
  return (
    <svg aria-hidden className={`pointer-events-none ${className}`} viewBox="0 0 40 1200" preserveAspectRatio="none">
      <motion.path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        opacity={opacity}
        style={{ pathLength: draw }}
      />
    </svg>
  );
}