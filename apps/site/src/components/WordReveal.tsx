/**
 * WordReveal — bold, word-by-word arrival. Each word rises from below with a
 * 30ms stagger and settles with spring physics (Thorgal letter-reveal timing,
 * motion.dev stagger pattern). Built on framer-motion, zero deps.
 * Words are split safely (no markup injection); reduced-motion renders plain.
 */
import { motion, useReducedMotion } from "framer-motion";
import { Children, isValidElement, type ReactNode } from "react";

const RISE = {
  hidden: { opacity: 0, y: "115%", rotateX: -35 },
  shown: (i: number) => ({
    opacity: 1,
    y: "0%",
    rotateX: 0,
    transition: { delay: i * 0.03, duration: 0.8, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

export function WordReveal({
  text,
  className = "",
  wordClassName = "",
  as: Tag = "span",
  once = true,
}: {
  text: string;
  className?: string;
  wordClassName?: string;
  as?: keyof React.JSX.IntrinsicElements;
  once?: boolean;
}) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  if (reduce) return <Tag className={className}>{text}</Tag>;
  const MotionTag = motion[Tag as "span"] ?? motion.span;
  return (
    <MotionTag
      className={`inline-block [perspective:1200px] ${className}`}
      initial="hidden"
      whileInView="shown"
      viewport={{ once, amount: 0.35 }}
      aria-label={text}
    >
      {words.map((w, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden [transform-style:preserve-3d] pb-[0.15em] -mb-[0.15em] align-bottom">
          <motion.span
            className={`inline-block will-change-transform ${wordClassName}`}
            custom={i}
            variants={RISE}
          >
            {w}
            {i < words.length - 1 ? " " : ""}
          </motion.span>
        </span>
      ))}
    </MotionTag>
  );
}

/** Line-by-line variant for big headlines (each line = one WordReveal with its own index offset). */
export function LinesReveal({ lines, className = "", lineClassName = "", baseDelay = 0, trigger = "view" }: { lines: string[]; className?: string; lineClassName?: string; baseDelay?: number; trigger?: "view" | "mount" }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{lines.join(" ")}</div>;
  const anim = { y: "0%", opacity: 1 };
  return (
    <div className={className}>
      {lines.map((line, i) => (
        <div key={i} className="overflow-hidden">
          <motion.div
            className={`inline-block ${lineClassName}`}
            initial={{ y: "115%", opacity: 0 }}
            {...(trigger === "mount" ? { animate: anim } : { whileInView: anim, viewport: { once: true, amount: 0.1 } })}
            transition={{ delay: baseDelay + i * 0.12, duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          >
            {line}
          </motion.div>
        </div>
      ))}
    </div>
  );
}