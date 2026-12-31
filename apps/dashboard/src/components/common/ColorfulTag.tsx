import { motion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon as X } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { getTagColor, getContrastColor } from '@/utils/tagPalette';

interface ColorfulTagProps {
  tagName: string;
  onRemove?: () => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: () => void;
}

/**
 * ColorfulTag Component
 * 
 * Displays a tag with vibrant color from the tag palette.
 * Automatically selects light or dark text for WCAG AA contrast.
 * Supports three sizes and optional remove button.
 * 
 * **Validates: Requirements 8.0 - Colorful Tag System**
 */
export function ColorfulTag({
  tagName,
  onRemove,
  size = 'md',
  className,
  onClick,
}: ColorfulTagProps) {
  const backgroundColor = getTagColor(tagName);
  const textColor = getContrastColor(backgroundColor);

  // Size classes
  const sizeClasses = {
    sm: 'px-2 py-1 text-xs',
    md: 'px-3 py-1.5 text-sm',
    lg: 'px-4 py-2 text-base',
  };

  // Text color classes
  const textColorClass = textColor === 'light' ? 'text-white' : 'text-gray-900';

  return (
    <motion.div
      initial={{ scale: 0.8, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.8, opacity: 0 }}
      transition={{ duration: 0.15 }}
      whileHover={{ scale: 1.05 }}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-medium transition-all duration-200',
        sizeClasses[size],
        textColorClass,
        className
      )}
      style={{
        backgroundColor,
        boxShadow: `0 2px 4px ${backgroundColor}40`,
      }}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={`Tag: ${tagName}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && onClick) {
          onClick();
        }
      }}
    >
      {/* Tag name */}
      <span className="truncate">{tagName}</span>

      {/* Remove button */}
      {onRemove && (
        <motion.button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          whileHover={{ scale: 1.2 }}
          whileTap={{ scale: 0.9 }}
          className={cn(
            'ml-0.5 rounded-full p-0.5 transition-opacity duration-200',
            textColor === 'light'
              ? 'hover:bg-white/20 focus:bg-white/20'
              : 'hover:bg-gray-900/20 focus:bg-gray-900/20'
          )}
          aria-label={`Remove tag: ${tagName}`}
        >
          <HugeiconsIcon icon={X} className={size === 'sm' ? 'h-3 w-3' : size === 'md' ? 'h-4 w-4' : 'h-5 w-5'}  />
        </motion.button>
      )}
    </motion.div>
  );
}
