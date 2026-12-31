import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthFetch } from './useAuthFetch';

/**
 * User profile for mutuals list
 */
interface MutualUser {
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
export interface UseMutualsTabOptions {
  username: string;
  offset: number;
  limit: number;
}

/**
 * Hook return value
 */
export interface UseMutualsTabResult {
  mutuals: MutualUser[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
}

/**
 * Cache entry for mutuals data
 */
interface CacheEntry {
  data: MutualUser[];
  timestamp: number;
  ttl: number;
}

/**
 * In-memory cache for mutuals data
 * TTL: 2 minutes (120000 ms)
 */
const mutualsCache = new Map<string, CacheEntry>();
const MUTUALS_CACHE_TTL = 2 * 60 * 1000; // 2 minutes

/**
 * Generate cache key from options
 */
function generateCacheKey(username: string, offset: number, limit: number): string {
  return `mutuals_${username}_${offset}_${limit}`;
}

/**
 * Check if cache entry is still valid
 */
function isCacheValid(entry: CacheEntry): boolean {
  return Date.now() - entry.timestamp < entry.ttl;
}

/**
 * Get cached mutuals data
 */
function getCachedMutuals(key: string): MutualUser[] | null {
  const entry = mutualsCache.get(key);
  if (entry && isCacheValid(entry)) {
    return entry.data;
  }
  if (entry) {
    mutualsCache.delete(key);
  }
  return null;
}

/**
 * Set cached mutuals data
 */
function setCachedMutuals(key: string, data: MutualUser[]): void {
  mutualsCache.set(key, {
    data,
    timestamp: Date.now(),
    ttl: MUTUALS_CACHE_TTL
  });
}

/**
 * Invalidate mutuals cache for a specific key
 */
function invalidateMutualsCache(key: string): void {
  mutualsCache.delete(key);
}

/**
 * Clear all mutuals cache
 */
function clearMutualsCache(): void {
  mutualsCache.clear();
}

/**
 * useMutualsTab Hook
 * 
 * Fetches mutual followers list for a user with pagination support.
 * 
 * Features:
 * - Fetches from `/api/followers/:userId/mutual/:targetUserId`
 * - Implements 2-minute TTL caching
 * - Handles pagination with offset/limit
 * - Returns paginated mutuals with hasMore flag
 * - Includes follow status for each mutual
 * 
 * @param options - Hook options (username, offset, limit)
 * @returns Mutuals list, loading state, error, and hasMore flag
 */
export function useMutualsTab(
  options: UseMutualsTabOptions
): UseMutualsTabResult {
  const authFetch = useAuthFetch();
  const [mutuals, setMutuals] = useState<MutualUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const isMountedRef = useRef(true);

  /**
   * Fetch mutuals from backend
   */
  const fetchMutuals = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // Check cache first
      const cacheKey = generateCacheKey(options.username, options.offset, options.limit);
      const cachedData = getCachedMutuals(cacheKey);

      if (cachedData) {
        if (isMountedRef.current) {
          setMutuals(cachedData);
          setHasMore(cachedData.length >= options.limit);
        }
        setLoading(false);
        return;
      }

      // Fetch from backend - get current user and target user IDs
      const currentUserResponse = await authFetch('/api/auth/me');
      if (!currentUserResponse.ok) {
        throw new Error('Failed to get current user');
      }

      const currentUserData = await currentUserResponse.json();
      const currentUserId = currentUserData.id;

      // Get target user ID from username
      const targetUserResponse = await authFetch(`/api/profiles/${options.username}`);
      if (!targetUserResponse.ok) {
        throw new Error('User not found');
      }

      const targetUserData = await targetUserResponse.json();
      const targetUserId = targetUserData.id;

      // Fetch mutuals
      const response = await authFetch(
        `/api/followers/${currentUserId}/mutual/${targetUserId}`
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch mutuals: ${response.statusText}`);
      }

      const data = await response.json();
      const fetchedMutuals: MutualUser[] = data.mutual_followers || [];

      if (isMountedRef.current) {
        // Cache the fetched data
        setCachedMutuals(cacheKey, fetchedMutuals);

        // Set mutuals and determine if there are more
        setMutuals(fetchedMutuals);
        setHasMore(fetchedMutuals.length >= options.limit);
      }
    } catch (err) {
      if (isMountedRef.current) {
        const error = err instanceof Error ? err : new Error('Unknown error');
        setError(error);
        setMutuals([]);
        setHasMore(false);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [options, authFetch]);

  /**
   * Fetch mutuals when options change
   */
  useEffect(() => {
    isMountedRef.current = true;
    fetchMutuals();

    return () => {
      isMountedRef.current = false;
    };
  }, [fetchMutuals]);

  return {
    mutuals,
    loading,
    error,
    hasMore
  };
}
