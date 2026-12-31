import type { Variants, MotionProps } from 'framer-motion';

/**
 * Shared Framer Motion variant objects for consistent animations
 * across all Cloud OS frontend components.
 */

/** Simple fade in/out — opacity 0→1, duration 0.15s */
const fadeIn: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
};

const fadeInTransition = { duration: 0.15 };

/** Dialog scale — scale 0.95→1 + opacity, in 0.15s, out 0.1s */
const dialogScale: Variants = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.1 } },
};

/** Slide down — y -8→0 + opacity, in 0.15s, out 0.1s */
const slideDown: Variants = {
  initial: { opacity: 0, y: -8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.15 } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.1 } },
};

/** Hover scale — whileHover scale 1.02, spring stiffness 300 damping 20 */
const hoverScale: MotionProps = {
  whileHover: { scale: 1.02 },
  transition: { type: 'spring', stiffness: 300, damping: 20 },
};

/** Dropdown mount — scale 0.95→1 + opacity, in 0.12s, out 0.08s */
const dropdownMount: Variants = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1, transition: { duration: 0.12 } },
  exit: { opacity: 0, scale: 0.95, transition: { duration: 0.08 } },
};

/** Pulse glow — opacity [0.5, 1, 0.5] repeating, duration 2s */
const pulseGlow: MotionProps = {
  animate: { opacity: [0.5, 1, 0.5] },
  transition: { duration: 2, repeat: Infinity, ease: 'easeInOut' },
};

/** Spring pop — scale 0→1, spring stiffness 260 damping 20 */
export const springPop: Variants = {
  initial: { scale: 0 },
  animate: {
    scale: 1,
    transition: { type: 'spring', stiffness: 260, damping: 20 },
  },
};

/** Crossfade — opacity 0→1, duration 0.2s */
const crossfade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};
