/**
 * Simple in-memory cache for frames data
 * Reduces API calls and improves performance
 */

interface CacheEntry<T> {
    data: T;
    timestamp: number;
}

interface CacheConfig {
    ttl?: number; // Time to live in milliseconds (default: 5 minutes)
    maxSize?: number; // Max number of entries (default: 100)
}

class FramesCache {
    private cache = new Map<string, CacheEntry<any>>();
    private ttl: number;
    private maxSize: number;

    constructor(config: CacheConfig = {}) {
        this.ttl = config.ttl || 5 * 60 * 1000; // 5 minutes default
        this.maxSize = config.maxSize || 100;
    }

    /**
     * Get a cached value
     */
    get<T>(key: string): T | null {
        const entry = this.cache.get(key);
        if (!entry) {
            return null;
        }

        // Check if entry is expired
        const age = Date.now() - entry.timestamp;
        if (age > this.ttl) {
            this.cache.delete(key);
            return null;
        }

        return entry.data as T;
    }

    /**
     * Set a cache value
     */
    set<T>(key: string, data: T): void {
        // Evict oldest entry if cache is full
        if (this.cache.size >= this.maxSize) {
            const firstKey = this.cache.keys().next().value;
            if (firstKey) {
                this.cache.delete(firstKey);
            }
        }

        this.cache.set(key, {
            data,
            timestamp: Date.now(),
        });
    }

    /**
     * Check if a key exists and is not expired
     */
    has(key: string): boolean {
        return this.get(key) !== null;
    }

    /**
     * Delete a specific cache entry
     */
    delete(key: string): void {
        this.cache.delete(key);
    }

    /**
     * Clear all cache entries
     */
    clear(): void {
        this.cache.clear();
    }

    /**
     * Invalidate cache for a frame (useful after updates)
     */
    invalidateFrame(frameId: string): void {
        this.delete(`frame:${frameId}`);
        this.delete('frames:list'); // Also invalidate list cache
    }

    /**
     * Get cache statistics
     */
    getStats() {
        return {
            size: this.cache.size,
            maxSize: this.maxSize,
            ttl: this.ttl,
        };
    }
}

// Singleton instance
export const framesCache = new FramesCache();


