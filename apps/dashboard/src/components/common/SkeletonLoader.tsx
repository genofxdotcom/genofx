/**
 * SkeletonLoader Component
 * 
 * A reusable skeleton loader with shimmer animation for loading states.
 * 
 * Features:
 * - Smooth shimmer animation
 * - Customizable dimensions
 * - Multiple preset shapes (line, circle, card)
 * - Respects prefers-reduced-motion
 * - Accessible
 * 
 * @example
 * ```tsx
 * <SkeletonLoader type="card" count={3} />
 * <SkeletonLoader type="line" width="100%" height="20px" />
 * <SkeletonLoader type="circle" width="48px" height="48px" />
 * ```
 */

import { motion } from 'framer-motion';
import { skeletonShimmerVariants, prefersReducedMotion } from '@/utils/animations';
import { cn } from '@/lib/utils';

interface SkeletonLoaderProps {
  type?: 'line' | 'circle' | 'card' | 'custom';
  width?: string;
  height?: string;
  count?: number;
  className?: string;
  gap?: string;
}

export function SkeletonLoader({
  type = 'line',
  width = '100%',
  height = '20px',
  count = 1,
  className = '',
  gap = '16px',
}: SkeletonLoaderProps) {
  const reducedMotion = prefersReducedMotion();

  const getShapeClasses = () => {
    switch (type) {
      case 'circle':
        return 'rounded-full';
      case 'card':
        return 'rounded-lg';
      case 'line':
        return 'rounded-md';
      default:
        return 'rounded-md';
    }
  };

  const getCardContent = () => {
    return (
      <div className="space-y-3">
        {/* Header */}
        <div className="flex gap-3">
          <div className="w-12 h-12 rounded-full bg-gradient-to-r from-muted to-muted-foreground/20" />
          <div className="flex-1 space-y-2">
            <div className="h-4 bg-gradient-to-r from-muted to-muted-foreground/20 rounded w-3/4" />
            <div className="h-3 bg-gradient-to-r from-muted to-muted-foreground/20 rounded w-1/2" />
          </div>
        </div>
        {/* Content */}
        <div className="space-y-2">
          <div className="h-4 bg-gradient-to-r from-muted to-muted-foreground/20 rounded" />
          <div className="h-4 bg-gradient-to-r from-muted to-muted-foreground/20 rounded w-5/6" />
        </div>
      </div>
    );
  };

  const skeletons = Array.from({ length: count }).map((_, i) => (
    <motion.div
      key={i}
      variants={skeletonShimmerVariants}
      animate={reducedMotion ? false : 'animate'}
      className={cn(
        'bg-gradient-to-r from-muted via-muted-foreground/10 to-muted',
        'bg-[length:200%_100%]',
        getShapeClasses(),
        className,
        type === 'card' && 'p-4 space-y-3'
      )}
      style={{
        width: type === 'card' ? '100%' : width,
        height: type === 'card' ? 'auto' : height,
      }}
      aria-busy="true"
      aria-label="Loading"
      role="status"
    >
      {type === 'card' && getCardContent()}
    </motion.div>
  ));

  if (count === 1) {
    return skeletons[0];
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap }}>
      {skeletons}
    </div>
  );
}
