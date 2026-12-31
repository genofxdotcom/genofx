/**
 * Ad Placement Manager
 * 
 * Manages random ad placement intervals across different page types.
 * Ensures ads are placed at random intervals between min and max values.
 * 
 * Page-specific intervals:
 * - HomePage: 3-20 posts
 * - ProfilePage: 5-15 posts
 * - DiscoverTab: 3-10 posts
 * - ReplyThreads: 5-20 replies
 * - CommunityTab: 3-15 posts
 */

export type PageType = 'HomePage' | 'ProfilePage' | 'DiscoverTab' | 'ReplyThreads' | 'CommunityTab';

interface AdIntervalConfig {
  min: number;
  max: number;
}

const PAGE_TYPE_INTERVALS: Record<PageType, AdIntervalConfig> = {
  HomePage: { min: 3, max: 20 },
  ProfilePage: { min: 5, max: 15 },
  DiscoverTab: { min: 3, max: 10 },
  ReplyThreads: { min: 5, max: 20 },
  CommunityTab: { min: 3, max: 15 },
};

/**
 * Generates a cryptographically secure random number between min and max (inclusive)
 * Uses the Web Crypto API for secure random number generation
 */
function generateSecureRandomInterval(min: number, max: number): number {
  if (min > max) {
    throw new Error('min must be less than or equal to max');
  }
  
  if (min === max) {
    return min;
  }

  // Use crypto.getRandomValues for secure random number generation
  const range = max - min + 1;
  const randomBuffer = new Uint32Array(1);
  
  try {
    crypto.getRandomValues(randomBuffer);
    const randomValue = randomBuffer[0];
    return (randomValue % range) + min;
  } catch (error) {
    // Fallback to Math.random if crypto is not available
    console.warn('Crypto API not available, falling back to Math.random');
    return Math.floor(Math.random() * range) + min;
  }
}

/**
 * Gets the ad interval configuration for a specific page type
 */
function getAdIntervalConfig(pageType: PageType): AdIntervalConfig {
  return PAGE_TYPE_INTERVALS[pageType] || PAGE_TYPE_INTERVALS.HomePage;
}

/**
 * Generates the next ad interval for a given page type
 */
function getAdInterval(pageType: PageType): number {
  const config = getAdIntervalConfig(pageType);
  return generateSecureRandomInterval(config.min, config.max);
}

/**
 * AdPlacementManager class for managing ad placement state
 */
export class AdPlacementManager {
  private currentInterval: number;
  private positionCounter: number;
  private pageType: PageType;

  constructor(pageType: PageType = 'HomePage') {
    this.pageType = pageType;
    this.currentInterval = getAdInterval(pageType);
    this.positionCounter = 0;
  }

  /**
   * Check if an ad should be placed at the current position
   */
  shouldPlaceAd(): boolean {
    return this.positionCounter === this.currentInterval;
  }

  /**
   * Increment the position counter and return whether an ad should be placed
   */
  incrementAndCheck(): boolean {
    const shouldPlace = this.shouldPlaceAd();
    
    if (shouldPlace) {
      // Reset for next ad
      this.currentInterval = getAdInterval(this.pageType);
      this.positionCounter = 0;
    } else {
      this.positionCounter++;
    }
    
    return shouldPlace;
  }

  /**
   * Reset the placement manager for a new page/thread
   */
  reset(): void {
    this.currentInterval = getAdInterval(this.pageType);
    this.positionCounter = 0;
  }

  /**
   * Change the page type and reset
   */
  setPageType(pageType: PageType): void {
    this.pageType = pageType;
    this.reset();
  }

  /**
   * Get the current state
   */
  getState() {
    return {
      pageType: this.pageType,
      currentInterval: this.currentInterval,
      positionCounter: this.positionCounter,
    };
  }
}

/**
 * Hook-friendly function to manage ad placement for a list of items
 * Returns an array of booleans indicating whether an ad should be placed at each position
 */
function calculateAdPlacements(itemCount: number, pageType: PageType = 'HomePage'): boolean[] {
  const placements: boolean[] = new Array(itemCount).fill(false);
  const manager = new AdPlacementManager(pageType);

  for (let i = 0; i < itemCount; i++) {
    if (manager.incrementAndCheck()) {
      placements[i] = true;
    }
  }

  return placements;
}

/**
 * Get all ad positions for a given item count
 * Returns an array of indices where ads should be placed
 */
function getAdPositions(itemCount: number, pageType: PageType = 'HomePage'): number[] {
  const placements = calculateAdPlacements(itemCount, pageType);
  return placements
    .map((shouldPlace, index) => shouldPlace ? index : -1)
    .filter(index => index !== -1);
}
