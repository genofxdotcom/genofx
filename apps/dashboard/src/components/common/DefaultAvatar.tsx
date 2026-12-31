import React from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';

type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

interface DefaultAvatarProps {
  name?: string; // Optional for backward compatibility, not used in rendering
  size?: AvatarSize;
  className?: string;
}

/**
 * DefaultAvatar Component
 *
 * Renders a default avatar with an "eaten donut" SVG graphic as a fallback
 * for users without custom profile pictures. The component is theme-aware
 * and scales proportionally at different sizes.
 *
 * Validates: Requirements 3.1-3.8
 *
 * @component
 * @example
 * // Basic usage
 * <DefaultAvatar size="md" />
 *
 * @example
 * // With custom className
 * <DefaultAvatar size="lg" className="border-2 border-primary" />
 */
export function DefaultAvatar({ name, size = 'md', className = '' }: DefaultAvatarProps) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  // Size mappings (in pixels)
  const sizeMap: Record<AvatarSize, number> = {
    sm: 32,
    md: 48,
    lg: 64,
    xl: 128,
  };

  const pixelSize = sizeMap[size];

  // Theme-aware colors
  const bgColor = isDark ? '#1f2937' : '#f3f4f6'; // Dark gray for dark mode, light gray for light mode
  const donutColor = isDark ? '#e5e7eb' : '#374151'; // Light gray for dark mode, dark gray for light mode
  const shineColor = isDark ? '#ffffff' : '#ffffff'; // White shine in both modes

  return (
    <svg
      width={pixelSize}
      height={pixelSize}
      viewBox="0 0 100 100"
      className={cn('rounded-full flex-shrink-0', className)}
      role="img"
      aria-label="Default avatar"
      style={{ backgroundColor: bgColor }}
    >
      {/* Outer circle (donut ring) */}
      <circle cx="50" cy="50" r="40" fill={donutColor} />

      {/* Inner circle (hole) */}
      <circle cx="50" cy="50" r="25" fill={bgColor} />

      {/* Bite mark (eaten portion) - upper right */}
      <path
        d="M 70 30 Q 80 40 75 50 Q 70 45 65 40 Z"
        fill={bgColor}
      />

      {/* Shine effect (ellipse on upper left) */}
      <ellipse
        cx="35"
        cy="35"
        rx="8"
        ry="10"
        fill={shineColor}
        opacity="0.3"
      />
    </svg>
  );
}


