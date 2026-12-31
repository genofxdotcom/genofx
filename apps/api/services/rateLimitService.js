/**
 * Rate Limit Service
 * 
 * Manages rate limiting using in-memory storage with cleanup.
 * For production, consider using Redis for distributed rate limiting.
 */

/**
 * In-memory rate limit store
 * Structure: { key: { count: number, resetTime: number } }
 */
const rateLimitStore = new Map();

/**
 * Cleanup interval (5 minutes)
 */
const CLEANUP_INTERVAL = 5 * 60 * 1000;

/**
 * Start cleanup timer
 */
function startCleanupTimer() {
  setInterval(() => {
    cleanupExpiredEntries();
  }, CLEANUP_INTERVAL);
}

/**
 * Clean up expired entries
 */
function cleanupExpiredEntries() {
  const now = Date.now();
  let cleaned = 0;

  for (const [key, value] of rateLimitStore.entries()) {
    if (value.resetTime < now) {
      rateLimitStore.delete(key);
      cleaned++;
    }
  }

  if (cleaned > 0) {
    console.log(`[RateLimit] Cleaned up ${cleaned} expired entries`);
  }
}

/**
 * Check rate limit and increment counter
 */
function checkRateLimit(key, limit, window) {
  const now = Date.now();
  let entry = rateLimitStore.get(key);

  // Create new entry if doesn't exist or expired
  if (!entry || entry.resetTime < now) {
    entry = {
      count: 0,
      resetTime: now + window
    };
    rateLimitStore.set(key, entry);
  }

  // Increment counter
  entry.count++;

  return entry.count;
}

/**
 * Get current rate limit count
 */
function getRateLimitCount(key) {
  const entry = rateLimitStore.get(key);
  if (!entry) {
    return 0;
  }

  // Return 0 if expired
  if (entry.resetTime < Date.now()) {
    rateLimitStore.delete(key);
    return 0;
  }

  return entry.count;
}

/**
 * Get rate limit info
 */
function getRateLimitInfo(key) {
  const entry = rateLimitStore.get(key);
  if (!entry) {
    return null;
  }

  const now = Date.now();
  if (entry.resetTime < now) {
    rateLimitStore.delete(key);
    return null;
  }

  return {
    count: entry.count,
    resetTime: entry.resetTime,
    resetIn: Math.ceil((entry.resetTime - now) / 1000)
  };
}

/**
 * Reset rate limit for a key
 */
function resetRateLimit(key) {
  rateLimitStore.delete(key);
}

/**
 * Reset all rate limits
 */
function resetAllRateLimits() {
  rateLimitStore.clear();
}

/**
 * Get rate limit statistics
 */
function getStats() {
  const now = Date.now();
  let active = 0;
  let expired = 0;

  for (const [, value] of rateLimitStore.entries()) {
    if (value.resetTime < now) {
      expired++;
    } else {
      active++;
    }
  }

  return {
    total: rateLimitStore.size,
    active,
    expired,
    memoryUsage: process.memoryUsage().heapUsed
  };
}

/**
 * Get all rate limit entries (for debugging)
 */
function getAllEntries() {
  const entries = [];
  const now = Date.now();

  for (const [key, value] of rateLimitStore.entries()) {
    entries.push({
      key,
      count: value.count,
      resetTime: value.resetTime,
      resetIn: Math.ceil((value.resetTime - now) / 1000),
      expired: value.resetTime < now
    });
  }

  return entries;
}

/**
 * Get rate limit entries for a pattern
 */
function getEntriesByPattern(pattern) {
  const entries = [];
  const regex = new RegExp(pattern);
  const now = Date.now();

  for (const [key, value] of rateLimitStore.entries()) {
    if (regex.test(key)) {
      entries.push({
        key,
        count: value.count,
        resetTime: value.resetTime,
        resetIn: Math.ceil((value.resetTime - now) / 1000),
        expired: value.resetTime < now
      });
    }
  }

  return entries;
}

/**
 * Get rate limit entries for an IP
 */
function getEntriesByIp(ip) {
  return getEntriesByPattern(`ip:${ip}`);
}

/**
 * Get rate limit entries for a user
 */
function getEntriesByUser(userId) {
  return getEntriesByPattern(`user:${userId}`);
}

/**
 * Get rate limit entries for an app
 */
function getEntriesByApp(appId) {
  return getEntriesByPattern(`${appId}`);
}

/**
 * Export all functions
 */
module.exports = {
  checkRateLimit,
  getRateLimitCount,
  getRateLimitInfo,
  resetRateLimit,
  resetAllRateLimits,
  getStats,
  getAllEntries,
  getEntriesByPattern,
  getEntriesByIp,
  getEntriesByUser,
  getEntriesByApp,
  cleanupExpiredEntries,
  startCleanupTimer
};

// Start cleanup timer on module load
startCleanupTimer();
