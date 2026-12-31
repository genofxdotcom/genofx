/**
 * Global Animation Utilities
 * 
 * Provides reusable animation variants and utilities for consistent animations
 * across the application using Framer Motion.
 * 
 * Features:
 * - Fade-in animations on page load
 * - Fade-in animations on scroll
 * - Hover-lift effects on cards
 * - Smooth transitions for state changes
 * - Loading skeleton animations
 * - Toast notification animations
 * - Respects prefers-reduced-motion for accessibility
 */

import { Variants } from 'framer-motion';

/**
 * Check if user prefers reduced motion
 */
export const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Get animation duration based on user preferences
 */
const getAnimationDuration = (duration: number): number => {
  return prefersReducedMotion() ? 0 : duration;
};

/**
 * Fade-in animation on page load
 * Duration: 300-400ms
 * Easing: easeOut
 * Stagger effect for multiple elements (50ms delay between items)
 */
const fadeInVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 20,
  },
  visible: (custom = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: custom * 0.05,
      duration: getAnimationDuration(0.4),
      ease: 'easeOut',
    },
  }),
};

/**
 * Fade-in animation on scroll
 * Duration: 300-400ms
 * Easing: easeOut
 */
const scrollFadeInVariants: Variants = {
  hidden: {
    opacity: 0,
    y: 30,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: getAnimationDuration(0.4),
      ease: 'easeOut',
    },
  },
};

/**
 * Hover-lift effect on cards
 * Lift distance: 4-8px (y: -4 to -8)
 * Shadow enhancement on hover
 * Duration: 150-200ms
 */
export const hoverLiftVariants: Variants = {
  initial: {
    y: 0,
  },
  hover: {
    y: -4,
    transition: {
      duration: getAnimationDuration(0.15),
      ease: 'easeOut',
    },
  },
};

/**
 * Smooth transitions for state changes
 * Duration: 150-300ms
 * Easing: easeOut or easeInOut
 */
const stateChangeVariants: Variants = {
  initial: {
    opacity: 0,
  },
  animate: {
    opacity: 1,
    transition: {
      duration: getAnimationDuration(0.3),
      ease: 'easeInOut',
    },
  },
  exit: {
    opacity: 0,
    transition: {
      duration: getAnimationDuration(0.2),
      ease: 'easeOut',
    },
  },
};

/**
 * Loading skeleton animation
 * Duration: 1.5-2s per cycle
 * Smooth wave effect across skeleton
 */
export const skeletonShimmerVariants: Variants = {
  animate: {
    backgroundPosition: ['200% 0', '-200% 0'],
    transition: {
      duration: getAnimationDuration(1.5),
      ease: 'linear',
      repeat: Infinity,
    },
  },
};

/**
 * Toast notification animation
 * Slide in from top
 * Duration: 200-300ms
 * Easing: easeOut
 */
const toastSlideInVariants: Variants = {
  hidden: {
    opacity: 0,
    y: -20,
  },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: getAnimationDuration(0.3),
      ease: 'easeOut',
    },
  },
  exit: {
    opacity: 0,
    y: -20,
    transition: {
      duration: getAnimationDuration(0.2),
      ease: 'easeOut',
    },
  },
};

/**
 * Button press animation
 * Quick scale effect on click
 */
const buttonPressVariants: Variants = {
  initial: {
    scale: 1,
  },
  tap: {
    scale: 0.95,
    transition: {
      duration: getAnimationDuration(0.1),
    },
  },
};

/**
 * Smooth page transition
 * Fade in/out between pages
 */
const pageTransitionVariants: Variants = {
  initial: {
    opacity: 0,
  },
  animate: {
    opacity: 1,
    transition: {
      duration: getAnimationDuration(0.3),
      ease: 'easeOut',
    },
  },
  exit: {
    opacity: 0,
    transition: {
      duration: getAnimationDuration(0.2),
      ease: 'easeOut',
    },
  },
};

/**
 * Smooth scale animation
 * Used for loading states and transitions
 */
const scaleInVariants: Variants = {
  hidden: {
    opacity: 0,
    scale: 0.95,
  },
  visible: {
    opacity: 1,
    scale: 1,
    transition: {
      duration: getAnimationDuration(0.3),
      ease: 'easeOut',
    },
  },
};

/**
 * Smooth slide animation
 * Used for modals and sidebars
 */
const slideInVariants: Variants = {
  hidden: {
    opacity: 0,
    x: -20,
  },
  visible: {
    opacity: 1,
    x: 0,
    transition: {
      duration: getAnimationDuration(0.3),
      ease: 'easeOut',
    },
  },
  exit: {
    opacity: 0,
    x: -20,
    transition: {
      duration: getAnimationDuration(0.2),
      ease: 'easeOut',
    },
  },
};

/**
 * Smooth rotate animation
 * Used for loading spinners
 */
const rotateVariants: Variants = {
  animate: {
    rotate: 360,
    transition: {
      duration: getAnimationDuration(1),
      ease: 'linear',
      repeat: Infinity,
    },
  },
};

/**
 * Pulse animation
 * Used for attention-grabbing elements
 */
const pulseVariants: Variants = {
  animate: {
    opacity: [1, 0.5, 1],
    transition: {
      duration: getAnimationDuration(2),
      ease: 'easeInOut',
      repeat: Infinity,
    },
  },
};

/**
 * Bounce animation
 * Used for notifications and alerts
 */
const bounceVariants: Variants = {
  animate: {
    y: [0, -10, 0],
    transition: {
      duration: getAnimationDuration(0.6),
      ease: 'easeInOut',
      repeat: Infinity,
    },
  },
};
