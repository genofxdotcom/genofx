import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthFetch } from './useAuthFetch';

/**
 * User profile for followers/following lists
 */
interface FollowingUser {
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
export interface UseFollowingTabOptions {
  username: string;
  offset: number;
  limit: number;
}

/**
 * Hook return value
 */
export interface UseFollowingTabResult {
  following: FollowingUser[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
}

/**
 * Cache entry for following data
 */
interface CacheEntry {
  data: FollowingUser[];
  timestamp: number;
  ttl: number;
}

/**
 * In-memory cache for following data
 * TTL: 2 minutes (120000 ms)
 */
const followingCache = new Map<string, CacheEntry>();
const FOLLOWING_CACHE_TTL = 2 * 60 * 1000; // 2 minutes

/**
 * Generate cache key from options
 */
function generateCacheKey(username: string, offset: number, limit: number): string {
  return `following_${username}_${offset}_${limit}`;
}

/**
 * Check if cache entry is still valid
 */
function isCacheValid(entry: CacheEntry): boolean {
  return Date.now() - entry.timestamp < entry.ttl;
}

/**
 * Get cached following data
 */
function getCachedFollowing(key: string): FollowingUser[] | null {
  const entry = followingCache.get(key);
  if (entry && isCacheValid(entry)) {
    return entry.data;
  }
  if (entry) {
    followingCache.delete(key);
  }
  return null;
}

/**
 * Set cached following data
 */
function setCachedFollowing(key: string, data: FollowingUser[]): void {
  followingCache.set(key, {
    data,
    timestamp: Date.now(),
    ttl: FOLLOWING_CACHE_TTL
  });
}

/**
 * Invalidate following cache for a specific key
 */
function invalidateFollowingCache(key: string): void {
  followingCache.delete(key);
}

/**
 * Clear all following cache
 */
function clearFollowingCache(): void {
  followingCache.clear();
}

/**
 * useFollowingTab Hook
 * 
 * Fetches following list for a user with pagination support.
 * 
 * Features:
 * - Fetches from `/api/followers/:userId/following`
 * - Implements 2-minute TTL caching
 * - Handles pagination with offset/limit
 * - Returns paginated following with hasMore flag
 * - Includes follow status for each user
 * 
 * @param options - Hook options (username, offset, limit)
 * @returns Following list, loading state, error, and hasMore flag
 */
export function useFollowingTab(
  options: UseFollowingTabOptions
): UseFollowingTabResult {
  const authFetch = useAuthFetch();
  const [following, setFollowing] = useState<FollowingUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const isMountedRef = useRef(true);

  /**
   * Fetch following from backend
   */
  const fetchFollowing = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // Check cache first
      const cacheKey = generateCacheKey(options.username, options.offset, options.limit);
      const cachedData = getCachedFollowing(cacheKey);

      if (cachedData) {
        if (isMountedRef.current) {
          setFollowing(cachedData);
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

      // Fetch following
      const params = new URLSearchParams({
        offset: options.offset.toString(),
        limit: options.limit.toString()
      });

      const response = await authFetch(`/api/followers/${userId}/following?${params.toString()}`);

      if (!response.ok) {
        throw new Error(`Failed to fetch following: ${response.statusText}`);
      }

      const data = await response.json();
      const fetchedFollowing: FollowingUser[] = data.following || [];

      if (isMountedRef.current) {
        // Cache the fetched data
        setCachedFollowing(cacheKey, fetchedFollowing);

        // Set following and determine if there are more
        setFollowing(fetchedFollowing);
        setHasMore(fetchedFollowing.length >= options.limit);
      }
    } catch (err) {
      if (isMountedRef.current) {
        const error = err instanceof Error ? err : new Error('Unknown error');
        setError(error);
        setFollowing([]);
        setHasMore(false);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [options, authFetch]);

  /**
   * Fetch following when options change
   */
  useEffect(() => {
    isMountedRef.current = true;
    fetchFollowing();

    return () => {
      isMountedRef.current = false;
    };
  }, [fetchFollowing]);

  return {
    following,
    loading,
    error,
    hasMore
  };
}
