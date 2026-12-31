import React, { useEffect, useState } from 'react';
import { DisplayAd } from './DisplayAd';
import { AdPlacementManager, PageType } from '@/utils/adPlacementManager';

interface AdContainerProps {
  /**
   * The type of page where the ad is being displayed
   */
  pageType?: PageType;
  
  /**
   * Optional CSS class for styling
   */
  className?: string;
  
  /**
   * Optional inline styles
   */
  style?: React.CSSProperties;
  
  /**
   * Callback when ad fails to load
   */
  onError?: () => void;
}

/**
 * AdContainer Component
 * 
 * Manages ad placement and rendering within content feeds.
 * Handles random interval calculation and ad display.
 * 
 * Usage:
 * ```tsx
 * <AdContainer pageType="HomePage" />
 * ```
 */
export const AdContainer: React.FC<AdContainerProps> = ({
  pageType = 'HomePage',
  className = '',
  style,
  onError,
}) => {
  const [isVisible, setIsVisible] = useState(true);
  const [adManager] = useState(() => new AdPlacementManager(pageType));

  useEffect(() => {
    // Update page type if it changes
    adManager.setPageType(pageType);
  }, [pageType, adManager]);

  if (!isVisible) {
    return null;
  }

  const handleError = () => {
    setIsVisible(false);
    onError?.();
  };

  return (
    <div
      className={`ad-container my-4 ${className}`}
      data-page-type={pageType}
      role="region"
      aria-label="Advertisement"
      style={style}
    >
      <DisplayAd
        className="w-full"
      />
    </div>
  );
};

/**
 * Hook to manage ad placement in a list of items
 * 
 * Usage:
 * ```tsx
 * const adPlacements = useAdPlacements(posts.length, 'HomePage');
 * 
 * {posts.map((post, index) => (
 *   <React.Fragment key={post.id}>
 *     {adPlacements[index] && <AdContainer pageType="HomePage" />}
 *     <PostCard post={post} />
 *   </React.Fragment>
 * ))}
 * ```
 */
export function useAdPlacements(itemCount: number, pageType: PageType = 'HomePage'): boolean[] {
  const [placements, setPlacements] = useState<boolean[]>([]);

  useEffect(() => {
    const manager = new AdPlacementManager(pageType);
    const newPlacements: boolean[] = [];

    for (let i = 0; i < itemCount; i++) {
      if (manager.incrementAndCheck()) {
        newPlacements[i] = true;
      } else {
        newPlacements[i] = false;
      }
    }

    setPlacements(newPlacements);
  }, [itemCount, pageType]);

  return placements;
}


