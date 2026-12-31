import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthFetch } from './useAuthFetch';

/**
 * User profile for followers/following lists
 */
interface FollowerUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  is_following?: boolean;
}

/**
 * Hook options
 */
export interface UseFollowersTabOptions {
  username: string;
  offset: number;
  limit: number;
}

/**
 * Hook return value
 */
export interface UseFollowersTabResult {
  followers: FollowerUser[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
}

/**
 * Cache entry for followers data
 */
interface CacheEntry {
  data: FollowerUser[];
  timestamp: number;
  ttl: number;
}

/**
 * In-memory cache for followers data
 * TTL: 2 minutes (120000 ms)
 */
const followersCache = new Map<string, CacheEntry>();
const FOLLOWERS_CACHE_TTL = 2 * 60 * 1000; // 2 minutes

/**
 * Generate cache key from options
 */
function generateCacheKey(username: string, offset: number, limit: number): string {
  return `followers_${username}_${offset}_${limit}`;
}

/**
 * Check if cache entry is still valid
 */
function isCacheValid(entry: CacheEntry): boolean {
  return Date.now() - entry.timestamp < entry.ttl;
}

/**
 * Get cached followers data
 */
function getCachedFollowers(key: string): FollowerUser[] | null {
  const entry = followersCache.get(key);
  if (entry && isCacheValid(entry)) {
    return entry.data;
  }
  if (entry) {
    followersCache.delete(key);
  }
  return null;
}

/**
 * Set cached followers data
 */
function setCachedFollowers(key: string, data: FollowerUser[]): void {
  followersCache.set(key, {
    data,
    timestamp: Date.now(),
    ttl: FOLLOWERS_CACHE_TTL
  });
}

/**
 * Invalidate followers cache for a specific key
 */
function invalidateFollowersCache(key: string): void {
  followersCache.delete(key);
}

/**
 * Clear all followers cache
 */
function clearFollowersCache(): void {
  followersCache.clear();
}

/**
 * useFollowersTab Hook
 * 
 * Fetches followers list for a user with pagination support.
 * 
 * Features:
 * - Fetches from `/api/followers/:userId/followers`
 * - Implements 2-minute TTL caching
 * - Handles pagination with offset/limit
 * - Returns paginated followers with hasMore flag
 * - Includes follow status for each follower
 * 
 * @param options - Hook options (username, offset, limit)
 * @returns Followers list, loading state, error, and hasMore flag
 */
export function useFollowersTab(
  options: UseFollowersTabOptions
): UseFollowersTabResult {
  const authFetch = useAuthFetch();
  const [followers, setFollowers] = useState<FollowerUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const isMountedRef = useRef(true);

  /**
   * Fetch followers from backend
   */
  const fetchFollowers = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // Check cache first
      const cacheKey = generateCacheKey(options.username, options.offset, options.limit);
      const cachedData = getCachedFollowers(cacheKey);

      if (cachedData) {
        if (isMountedRef.current) {
          setFollowers(cachedData);
          setHasMore(cachedData.length >= options.limit);
        }
        setLoading(false);
        return;
      }

      // Fetch from backend - get user ID first from username
      const userResponse = await authFetch(`/api/profiles/${options.username}`);
      if (!userResponse.ok) {
        throw new Error('User not found');
      }

      const userData = await userResponse.json();
      const userId = userData.id;

      // Fetch followers
      const params = new URLSearchParams({
        offset: options.offset.toString(),
        limit: options.limit.toString()
      });

      const response = await authFetch(`/api/followers/${userId}/followers?${params.toString()}`);

      if (!response.ok) {
        throw new Error(`Failed to fetch followers: ${response.statusText}`);
      }

      const data = await response.json();
      const fetchedFollowers: FollowerUser[] = data.followers || [];

      if (isMountedRef.current) {
        // Cache the fetched data
        setCachedFollowers(cacheKey, fetchedFollowers);

        // Set followers and determine if there are more
        setFollowers(fetchedFollowers);
        setHasMore(fetchedFollowers.length >= options.limit);
      }
    } catch (err) {
      if (isMountedRef.current) {
        const error = err instanceof Error ? err : new Error('Unknown error');
        setError(error);
        setFollowers([]);
        setHasMore(false);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [options, authFetch]);

  /**
   * Fetch followers when options change
   */
  useEffect(() => {
    isMountedRef.current = true;
    fetchFollowers();

    return () => {
      isMountedRef.current = false;
    };
  }, [fetchFollowers]);

  return {
    followers,
    loading,
    error,
    hasMore
  };
}
