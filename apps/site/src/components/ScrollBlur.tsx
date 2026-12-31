/**
 * ScrollBlur — reveal-on-scroll wrapper. Content starts blurred, dimmed and slightly down,
 * then animates sharp + in as it enters the viewport. A lightweight site-wide "scroll blur"
 * effect built on framer-motion's whileInView (no extra deps). Respects prefers-reduced-motion.
 */
import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

export function ScrollBlur({
  children,
  className = "",
  delay = 0.15,
  amount = 0.2,
  y = 24,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  amount?: number; // how much of the element must be visible to trigger
  y?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, filter: "blur(12px)", y }}
      whileInView={{ opacity: 1, filter: "blur(0px)", y: 0 }}
      viewport={{ once: true, amount }}
      transition={{ duration: 0.45, delay: delay * 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
