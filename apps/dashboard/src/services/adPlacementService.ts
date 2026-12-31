/**
 * Ad Placement Service
 * Manages ad placement logic for community feeds and pages
 * Determines when and where ads should be displayed
 */

export interface AdPlacementConfig {
  frequency: number;      // Show ad every N posts
  startAfter: number;     // Start showing ads after N posts
  maxAds: number;         // Maximum ads per page
}

/**
 * Default ad placement configuration
 * Shows ads every 3 posts, starting after 2 posts, max 5 ads per page
 */
const DEFAULT_AD_CONFIG: AdPlacementConfig = {
  frequency: 3,
  startAfter: 2,
  maxAds: 5,
};

/**
 * Determines if an ad should be shown at a given post index
 * 
 * @param postIndex - The index of the post (0-based)
 * @param config - Ad placement configuration
 * @returns true if an ad should be shown at this position
 * 
 * @example
 * // Show ads at positions 2, 5, 8, 11, etc.
 * shouldShowAd(2, { frequency: 3, startAfter: 2, maxAds: 5 }) // true
 * shouldShowAd(3, { frequency: 3, startAfter: 2, maxAds: 5 }) // false
 */
export const shouldShowAd = (
  postIndex: number,
  config: AdPlacementConfig = DEFAULT_AD_CONFIG
): boolean => {
  // Don't show ads before startAfter position
  if (postIndex < config.startAfter) {
    return false;
  }

  // Show ad every N posts after startAfter
  return (postIndex - config.startAfter) % config.frequency === 0;
};

/**
 * Calculates the number of ads that will be shown for a given number of posts
 * 
 * @param totalPosts - Total number of posts
 * @param config - Ad placement configuration
 * @returns Number of ads that will be shown
 * 
 * @example
 * // With 10 posts, frequency 3, startAfter 2, maxAds 5
 * // Ads at positions: 2, 5, 8 = 3 ads
 * getAdCount(10, { frequency: 3, startAfter: 2, maxAds: 5 }) // 3
 */
const getAdCount = (
  totalPosts: number,
  config: AdPlacementConfig = DEFAULT_AD_CONFIG
): number => {
  let count = 0;
  for (let i = config.startAfter; i < totalPosts; i += config.frequency) {
    if (count >= config.maxAds) break;
    count++;
  }
  return count;
};

/**
 * Gets all positions where ads should be shown
 * 
 * @param totalPosts - Total number of posts
 * @param config - Ad placement configuration
 * @returns Array of post indices where ads should be shown
 * 
 * @example
 * // With 10 posts, frequency 3, startAfter 2, maxAds 5
 * getAdPositions(10, { frequency: 3, startAfter: 2, maxAds: 5 }) // [2, 5, 8]
 */
const getAdPositions = (
  totalPosts: number,
  config: AdPlacementConfig = DEFAULT_AD_CONFIG
): number[] => {
  const positions: number[] = [];
  for (let i = config.startAfter; i < totalPosts; i += config.frequency) {
    if (positions.length >= config.maxAds) break;
    positions.push(i);
  }
  return positions;
};


