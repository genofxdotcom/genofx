/**
 * SkeletonBoundary Component
 * 
 * A wrapper component that displays skeleton loaders while content is loading.
 * Ensures skeletons never cover page layout (sidebar, header).
 * 
 * Features:
 * - Automatic loading state detection
 * - Customizable skeleton type and count
 * - Respects layout boundaries
 * - Smooth transitions
 * - Accessible
 * 
 * @example
 * ```tsx
 * <SkeletonBoundary isLoading={isLoading} skeletonType="card" skeletonCount={3}>
 *   <YourContent />
 * </SkeletonBoundary>
 * ```
 */

import React from 'react';
import { SkeletonLoader } from './SkeletonLoader';
import { cn } from '@/lib/utils';

interface SkeletonBoundaryProps {
  isLoading: boolean;
  children: React.ReactNode;
  skeletonType?: 'line' | 'circle' | 'card' | 'custom';
  skeletonCount?: number;
  skeletonHeight?: string;
  skeletonWidth?: string;
  className?: string;
  fallback?: React.ReactNode;
}

export function SkeletonBoundary({
  isLoading,
  children,
  skeletonType = 'card',
  skeletonCount = 3,
  skeletonHeight,
  skeletonWidth,
  className = '',
  fallback,
}: SkeletonBoundaryProps) {
  if (isLoading) {
    return (
      <div className={cn('w-full', className)}>
        {fallback || (
          <SkeletonLoader
            type={skeletonType}
            count={skeletonCount}
            height={skeletonHeight}
            width={skeletonWidth}
          />
        )}
      </div>
    );
  }

  return <>{children}</>;
}
