import { useState, useEffect } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft02Icon as ChevronLeft, ArrowRight02Icon as ChevronRight } from '@hugeicons/core-free-icons';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';

interface ImageCarouselProps {
  images: Array<{
    url: string;
    alt?: string;
  }>;
  className?: string;
  maxHeight?: string;
  onImageClick?: (index: number) => void;
}

/**
 * ImageCarousel Component
 * 
 * Displays images in two formats:
 * - Single image: Fixed display, full width, max 400px height, maintains aspect ratio
 * - Multiple images (2-4): Carousel with navigation arrows, 2x2 grid preview, image counter
 * 
 * Validates: Requirements 4 & 5
 */
export function ImageCarousel({
  images,
  className = '',
  maxHeight = '400px',
  onImageClick,
}: ImageCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isAutoPlay, setIsAutoPlay] = useState(true);

  // Hooks must run on every render, BEFORE any early return below (rules of hooks).
  // Auto-play carousel (optional - can be disabled)
  useEffect(() => {
    if (!isAutoPlay || !images || images.length <= 1) return;

    const timer = setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % images.length);
    }, 5000);

    return () => clearTimeout(timer);
  }, [currentIndex, isAutoPlay, images?.length]);

  // Validate image count (2-4 for carousel, 1 for single)
  if (!images || images.length === 0) {
    return null;
  }

  // Single image display
  if (images.length === 1) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className={cn('rounded-lg overflow-hidden border border-border/30', className)}
        onClick={() => onImageClick?.(0)}
      >
        <div
          className="relative w-full overflow-hidden bg-muted"
          style={{ maxHeight }}
        >
          <img
            src={images[0].url}
            alt={images[0].alt || 'Post image'}
            className="w-full h-full object-cover hover:opacity-90 transition-opacity cursor-pointer"
            loading="lazy"
          />
        </div>
      </motion.div>
    );
  }

  // Multiple images carousel (2-4 images)
  const handlePrevious = () => {
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
    setIsAutoPlay(false);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % images.length);
    setIsAutoPlay(false);
  };

  const handleThumbnailClick = (index: number) => {
    setCurrentIndex(index);
    setIsAutoPlay(false);
    onImageClick?.(index);
  };


  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className={cn('rounded-lg overflow-hidden border border-border/30', className)}
    >
      <div className="space-y-3 p-3 bg-muted/20">
        {/* Main carousel display */}
        <div
          className="relative w-full overflow-hidden rounded-lg bg-muted"
          style={{ maxHeight }}
          onMouseEnter={() => setIsAutoPlay(false)}
          onMouseLeave={() => setIsAutoPlay(true)}
        >
          <AnimatePresence mode="wait">
            <motion.img
              key={currentIndex}
              src={images[currentIndex].url}
              alt={images[currentIndex].alt || `Image ${currentIndex + 1}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="w-full h-full object-cover cursor-pointer"
              onClick={() => onImageClick?.(currentIndex)}
              loading="lazy"
            />
          </AnimatePresence>

          {/* Navigation arrows */}
          <motion.button
            onClick={handlePrevious}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
            className="absolute left-2 top-1/2 -translate-y-1/2 p-2 bg-black/50 hover:bg-black/70 rounded-full text-white transition-colors z-10"
            aria-label="Previous image"
          >
            <HugeiconsIcon icon={ChevronLeft} className="w-5 h-5"  />
          </motion.button>

          <motion.button
            onClick={handleNext}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-black/50 hover:bg-black/70 rounded-full text-white transition-colors z-10"
            aria-label="Next image"
          >
            <HugeiconsIcon icon={ChevronRight} className="w-5 h-5"  />
          </motion.button>

          {/* Image counter */}
          <div className="absolute bottom-2 right-2 px-3 py-1 bg-black/60 text-white text-xs rounded-full font-medium">
            {currentIndex + 1} of {images.length}
          </div>
        </div>

        {/* Navigation controls */}
        <div className="flex items-center justify-between px-1">
          <motion.button
            onClick={handlePrevious}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="px-3 py-1 text-xs font-medium bg-muted hover:bg-muted/80 rounded transition-colors"
            aria-label="Previous image"
          >
            ← Previous
          </motion.button>

          <span className="text-xs text-muted-foreground font-medium">
            {currentIndex + 1} / {images.length}
          </span>

          <motion.button
            onClick={handleNext}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="px-3 py-1 text-xs font-medium bg-muted hover:bg-muted/80 rounded transition-colors"
            aria-label="Next image"
          >
            Next →
          </motion.button>
        </div>

        {/* 2x2 Grid preview */}
        <div className="grid grid-cols-4 gap-1">
          {images.map((image, index) => (
            <motion.button
              key={index}
              onClick={() => handleThumbnailClick(index)}
              whileHover={{ scale: 1.05 }}
              className={cn(
                'relative w-full aspect-square rounded overflow-hidden border-2 transition-all',
                index === currentIndex
                  ? 'border-accent ring-2 ring-accent/50'
                  : 'border-border hover:border-accent/50'
              )}
              aria-label={`View image ${index + 1}`}
            >
              <img
                src={image.url}
                alt={image.alt || `Thumbnail ${index + 1}`}
                className="w-full h-full object-cover"
                loading="lazy"
              />
              {index === currentIndex && (
                <div className="absolute inset-0 bg-accent/20" />
              )}
            </motion.button>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
