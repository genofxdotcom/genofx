import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthFetch } from './useAuthFetch';

/**
 * Post interface for feed
 */
export interface FeedPost {
  id: string;
  content: string;
  author_id: string;
  author_name: string;
  username: string;
  avatar_url?: string;
  created_at: string;
  like_count: number;
  comment_count: number;
  repost_count: number;
  hashtags?: string[];
  tags?: string[];
  source?: 'interest' | 'suggestion' | 'connection' | 'followed' | 'random' | 'own';
}

/**
 * Feed type for algorithm selection
 */
type FeedType = 'personalized' | 'public';

/**
 * Hook options
 */
interface UseAdvancedFeedAlgorithmOptions {
  offset: number;
  limit: number;
  userId?: string;
  feedType?: FeedType;
}

/**
 * Hook return value
 */
interface UseAdvancedFeedAlgorithmResult {
  posts: FeedPost[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
}

/**
 * Cache entry for feed data
 */
interface CacheEntry {
  data: FeedPost[];
  timestamp: number;
  ttl: number;
}

/**
 * In-memory cache for feed data
 * TTL: 5 minutes (300000 ms)
 */
const feedCache = new Map<string, CacheEntry>();
const FEED_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Generate cache key from options
 */
function generateCacheKey(options: UseAdvancedFeedAlgorithmOptions): string {
  const feedType = options.feedType || 'personalized';
  return `feed_${feedType}_${options.userId || 'anonymous'}_${options.offset}_${options.limit}`;
}

/**
 * Check if cache entry is still valid
 */
function isCacheValid(entry: CacheEntry): boolean {
  return Date.now() - entry.timestamp < entry.ttl;
}

/**
 * Get cached feed data
 */
function getCachedFeed(key: string): FeedPost[] | null {
  const entry = feedCache.get(key);
  if (entry && isCacheValid(entry)) {
    return entry.data;
  }
  if (entry) {
    feedCache.delete(key);
  }
  return null;
}

/**
 * Set cached feed data
 */
function setCachedFeed(key: string, data: FeedPost[]): void {
  feedCache.set(key, {
    data,
    timestamp: Date.now(),
    ttl: FEED_CACHE_TTL
  });
}

/**
 * Invalidate feed cache for a specific key
 */
function invalidateFeedCache(key: string): void {
  feedCache.delete(key);
}

/**
 * Clear all feed cache
 */
function clearFeedCache(): void {
  feedCache.clear();
}

/**
 * Advanced Feed Algorithm Hook
 * 
 * Supports two feed types:
 * 
 * **Personalized Feed** (HomePage):
 * - 40% interest-based posts
 * - 20% suggestion posts
 * - 20% connection posts
 * - 15% followed user posts
 * - 5% random user posts
 * 
 * **Public Community Feed** (LobbyTab):
 * - 35% trending posts
 * - 30% recent posts
 * - 20% popular posts
 * - 10% community posts
 * - 5% random posts
 * 
 * Features:
 * - Filters blocked/muted accounts
 * - Adapts based on user interactions
 * - Implements 5-minute TTL caching
 * - Handles pagination with offset/limit
 * - Returns paginated posts with hasMore flag
 * 
 * @param options - Hook options (offset, limit, userId, feedType)
 * @returns Feed posts, loading state, error, and hasMore flag
 */
function useAdvancedFeedAlgorithm(
  options: UseAdvancedFeedAlgorithmOptions
): UseAdvancedFeedAlgorithmResult {
  const authFetch = useAuthFetch();
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const isMountedRef = useRef(true);

  /**
   * Fetch feed posts from backend
   */
  const fetchFeed = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // Check cache first
      const cacheKey = generateCacheKey(options);
      const cachedData = getCachedFeed(cacheKey);

      if (cachedData) {
        if (isMountedRef.current) {
          setPosts(cachedData);
          // Determine if there are more posts
          setHasMore(cachedData.length >= options.limit);
        }
        setLoading(false);
        return;
      }

      // Fetch from backend
      const feedType = options.feedType || 'personalized';
      const params = new URLSearchParams({
        offset: options.offset.toString(),
        limit: options.limit.toString(),
        feedType: feedType
      });

      const response = await authFetch(`/api/posts/feed?${params.toString()}`);

      if (!response.ok) {
        throw new Error(`Failed to fetch feed: ${response.statusText}`);
      }

      const data = await response.json();
      const fetchedPosts: FeedPost[] = data.posts || [];

      if (isMountedRef.current) {
        // Cache the fetched data
        setCachedFeed(cacheKey, fetchedPosts);

        // Set posts and determine if there are more
        setPosts(fetchedPosts);
        setHasMore(fetchedPosts.length >= options.limit);
      }
    } catch (err) {
      if (isMountedRef.current) {
        const error = err instanceof Error ? err : new Error('Unknown error');
        setError(error);
        setPosts([]);
        setHasMore(false);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [options, authFetch]);

  /**
   * Fetch feed when options change
   */
  useEffect(() => {
    isMountedRef.current = true;
    fetchFeed();

    return () => {
      isMountedRef.current = false;
    };
  }, [fetchFeed]);

  return {
    posts,
    loading,
    error,
    hasMore
  };
}

/**
 * Hook to track user interactions for algorithm adaptation
 * This hook can be used to track likes, comments, shares
 * and adapt the feed algorithm accordingly
 */
function useTrackFeedInteraction(postId: string, interactionType: 'like' | 'comment' | 'share') {
  const authFetch = useAuthFetch();

  const trackInteraction = useCallback(async () => {
    try {
      await authFetch(`/api/posts/${postId}/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ type: interactionType })
      });
    } catch (error) {
      console.error('Failed to track interaction:', error);
    }
  }, [postId, interactionType, authFetch]);

  return trackInteraction;
}
