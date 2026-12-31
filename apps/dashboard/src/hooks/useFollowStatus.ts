import { useState, useEffect, useCallback } from 'react';
import { useAuthFetch } from './useAuthFetch';

/**
 * Cache entry for follow status with TTL
 */
interface CacheEntry {
  isFollowing: boolean;
  timestamp: number;
}

/**
 * In-memory cache for follow status with 1-minute TTL
 */
const followStatusCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 1000; // 1 minute

/**
 * Hook to fetch and cache follow status for a user
 *
 * @param username - The username to check follow status for
 * @returns Object with isFollowing, loading, and error states
 *
 * @example
 * const { isFollowing, loading, error } = useFollowStatus('john_doe');
 */
export function useFollowStatus(username: string | null | undefined) {
  const authFetch = useAuthFetch();
  const [isFollowing, setIsFollowing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  /**
   * Check if cache entry is still valid
   */
  const isCacheValid = useCallback((entry: CacheEntry): boolean => {
    return Date.now() - entry.timestamp < CACHE_TTL_MS;
  }, []);

  /**
   * Fetch follow status from API or cache
   */
  const fetchFollowStatus = useCallback(async () => {
    if (!username) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Check cache first
      const cached = followStatusCache.get(username);
      if (cached && isCacheValid(cached)) {
        setIsFollowing(cached.isFollowing);
        setLoading(false);
        return;
      }

      // Fetch from API
      const wsId = localStorage.getItem('genofx:current_workspace_id') || '';
      const qs = wsId ? `?workspace_id=${wsId}` : '';
      const response = await authFetch(`/api/profiles/${username}${qs}`);

      if (!response.ok) {
        // Fallback: try community endpoint
        const fallback = await authFetch(`/api/community/user/${username}`);
        if (fallback.ok) {
          const fbData = await fallback.json();
          const status = fbData.isFollowing || fbData.is_following || false;
          followStatusCache.set(username, { isFollowing: status, timestamp: Date.now() });
          setIsFollowing(status);
          return;
        }
        throw new Error(`Failed to fetch follow status`);
      }

      const data = await response.json();
      const status = data.isFollowing || data.is_following || data.user?.isFollowing || data.user?.is_following || false;

      // Update cache
      followStatusCache.set(username, {
        isFollowing: status,
        timestamp: Date.now(),
      });

      setIsFollowing(status);
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Unknown error');
      setError(error);
      console.error('Error fetching follow status:', error);
    } finally {
      setLoading(false);
    }
  }, [username, authFetch, isCacheValid]);

  useEffect(() => {
    fetchFollowStatus();
  }, [fetchFollowStatus]);

  return {
    isFollowing,
    loading,
    error,
  };
}

/**
 * Invalidate cache entry for a specific user
 * Useful after follow/unfollow actions
 */
export function invalidateFollowStatusCache(username: string) {
  followStatusCache.delete(username);
}

/**
 * Clear entire follow status cache
 */
function clearFollowStatusCache() {
  followStatusCache.clear();
}
