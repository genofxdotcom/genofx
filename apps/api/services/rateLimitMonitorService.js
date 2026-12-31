/**
 * Rate Limit Monitor Service
 * Tracks and displays API rate limit usage for each credential set
 * Uses Redis caching for performance (5-minute TTL)
 */

const redis = require('redis');
const logger = require('../utils/logger');

class RateLimitMonitor {
  constructor(redisClient = null) {
    this.redis = redisClient || redis.createClient({
      host: process.env.REDIS_HOST || 'localhost',
      port: process.env.REDIS_PORT || 6379,
      db: process.env.REDIS_DB || 0,
    });
    this.CACHE_TTL = 300; // 5 minutes in seconds
    this.WARNING_THRESHOLD = 80; // 80% usage triggers warning
  }

  /**
   * Track an API call for a credential
   * Increments the call counter and updates rate limit info
   * @param {string} credentialId - The credential ID
   * @param {string} platform - The social platform
   * @returns {Promise<void>}
   */
  async trackApiCall(credentialId, platform) {
    try {
      const cacheKey = `rate_limit:${credentialId}`;
      
      // Get current rate limit info from cache
      let rateLimitInfo = await this.getRateLimitInfo(credentialId);
      
      if (!rateLimitInfo) {
        logger.warn(`No rate limit info found for credential ${credentialId}`);
        return;
      }

      // Decrement remaining quota
      if (rateLimitInfo.remaining > 0) {
        rateLimitInfo.remaining--;
      }

      // Update last updated timestamp
      rateLimitInfo.lastUpdated = new Date();

      // Calculate percentage used
      rateLimitInfo.percentageUsed = Math.round(
        ((rateLimitInfo.totalLimit - rateLimitInfo.remaining) / rateLimitInfo.totalLimit) * 100
      );

      // Update cache
      await this.redis.setex(
        cacheKey,
        this.CACHE_TTL,
        JSON.stringify(rateLimitInfo)
      );

      logger.info(`Tracked API call for credential ${credentialId}. Remaining: ${rateLimitInfo.remaining}/${rateLimitInfo.totalLimit}`);
    } catch (error) {
      logger.error(`Error tracking API call for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Get rate limit information for a credential
   * Returns cached data if available, otherwise queries database
   * @param {string} credentialId - The credential ID
   * @returns {Promise<RateLimitInfo|null>}
   */
  async getRateLimitInfo(credentialId) {
    try {
      const cacheKey = `rate_limit:${credentialId}`;

      // Try to get from cache first
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }

      // If not in cache, query database
      const db = require('../config/database');
      const result = await db.query(
        'SELECT * FROM rate_limit_tracking WHERE credential_id = $1',
        [credentialId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      const rateLimitInfo = {
        credentialId: row.credential_id,
        platform: row.platform,
        totalLimit: row.total_limit,
        remaining: row.remaining,
        reset: new Date(row.reset),
        resetInSeconds: Math.ceil((new Date(row.reset) - new Date()) / 1000),
        percentageUsed: Math.round(
          ((row.total_limit - row.remaining) / row.total_limit) * 100
        ),
        lastUpdated: new Date(row.last_updated),
        warningThreshold: this.WARNING_THRESHOLD,
      };

      // Cache the result
      await this.redis.setex(
        cacheKey,
        this.CACHE_TTL,
        JSON.stringify(rateLimitInfo)
      );

      return rateLimitInfo;
    } catch (error) {
      logger.error(`Error getting rate limit info for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Check if a credential has remaining quota
   * @param {string} credentialId - The credential ID
   * @returns {Promise<boolean>} - True if quota available, false if exceeded
   */
  async checkRateLimit(credentialId) {
    try {
      const rateLimitInfo = await this.getRateLimitInfo(credentialId);

      if (!rateLimitInfo) {
        logger.warn(`No rate limit info found for credential ${credentialId}`);
        return false;
      }

      // Check if reset time has passed
      if (new Date() >= rateLimitInfo.reset) {
        // Reset has occurred, update database and cache
        await this.resetRateLimit(credentialId);
        return true;
      }

      // Check if quota available
      return rateLimitInfo.remaining > 0;
    } catch (error) {
      logger.error(`Error checking rate limit for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Get the reset time for a credential's rate limit
   * @param {string} credentialId - The credential ID
   * @returns {Promise<Date|null>} - The reset time or null if not found
   */
  async getResetTime(credentialId) {
    try {
      const rateLimitInfo = await this.getRateLimitInfo(credentialId);

      if (!rateLimitInfo) {
        return null;
      }

      return rateLimitInfo.reset;
    } catch (error) {
      logger.error(`Error getting reset time for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Update rate limit info from API response headers
   * Parses platform-specific rate limit headers and updates database/cache
   * @param {string} credentialId - The credential ID
   * @param {Object} headers - Response headers from API call
   * @returns {Promise<void>}
   */
  async updateRateLimitFromResponse(credentialId, headers) {
    try {
      const cacheKey = `rate_limit:${credentialId}`;

      // Get current rate limit info
      let rateLimitInfo = await this.getRateLimitInfo(credentialId);

      if (!rateLimitInfo) {
        logger.warn(`No rate limit info found for credential ${credentialId}`);
        return;
      }

      // Parse rate limit headers (platform-specific)
      const platform = rateLimitInfo.platform;
      let updated = false;

      if (platform === 'instagram' || platform === 'facebook') {
        // Instagram/Facebook uses x-rate-limit-* headers
        if (headers['x-rate-limit-limit']) {
          rateLimitInfo.totalLimit = parseInt(headers['x-rate-limit-limit']);
          updated = true;
        }
        if (headers['x-rate-limit-remaining']) {
          rateLimitInfo.remaining = parseInt(headers['x-rate-limit-remaining']);
          updated = true;
        }
        if (headers['x-rate-limit-reset']) {
          rateLimitInfo.reset = new Date(parseInt(headers['x-rate-limit-reset']) * 1000);
          updated = true;
        }
      } else if (platform === 'linkedin') {
        // LinkedIn uses X-LI-RateLimit-* headers
        if (headers['x-li-ratelimit-limit']) {
          rateLimitInfo.totalLimit = parseInt(headers['x-li-ratelimit-limit']);
          updated = true;
        }
        if (headers['x-li-ratelimit-remaining']) {
          rateLimitInfo.remaining = parseInt(headers['x-li-ratelimit-remaining']);
          updated = true;
        }
        if (headers['x-li-ratelimit-reset']) {
          rateLimitInfo.reset = new Date(parseInt(headers['x-li-ratelimit-reset']) * 1000);
          updated = true;
        }
      } else if (platform === 'tiktok') {
        // TikTok uses x-ratelimit-* headers
        if (headers['x-ratelimit-limit']) {
          rateLimitInfo.totalLimit = parseInt(headers['x-ratelimit-limit']);
          updated = true;
        }
        if (headers['x-ratelimit-remaining']) {
          rateLimitInfo.remaining = parseInt(headers['x-ratelimit-remaining']);
          updated = true;
        }
        if (headers['x-ratelimit-reset']) {
          rateLimitInfo.reset = new Date(parseInt(headers['x-ratelimit-reset']) * 1000);
          updated = true;
        }
      } else if (platform === 'pinterest') {
        // Pinterest uses X-RateLimit-* headers
        if (headers['x-ratelimit-limit']) {
          rateLimitInfo.totalLimit = parseInt(headers['x-ratelimit-limit']);
          updated = true;
        }
        if (headers['x-ratelimit-remaining']) {
          rateLimitInfo.remaining = parseInt(headers['x-ratelimit-remaining']);
          updated = true;
        }
        if (headers['x-ratelimit-reset']) {
          rateLimitInfo.reset = new Date(parseInt(headers['x-ratelimit-reset']) * 1000);
          updated = true;
        }
      } else if (platform === 'threads') {
        // Threads uses x-rate-limit-* headers (similar to Instagram)
        if (headers['x-rate-limit-limit']) {
          rateLimitInfo.totalLimit = parseInt(headers['x-rate-limit-limit']);
          updated = true;
        }
        if (headers['x-rate-limit-remaining']) {
          rateLimitInfo.remaining = parseInt(headers['x-rate-limit-remaining']);
          updated = true;
        }
        if (headers['x-rate-limit-reset']) {
          rateLimitInfo.reset = new Date(parseInt(headers['x-rate-limit-reset']) * 1000);
          updated = true;
        }
      }

      if (updated) {
        // Calculate percentage used
        rateLimitInfo.percentageUsed = Math.round(
          ((rateLimitInfo.totalLimit - rateLimitInfo.remaining) / rateLimitInfo.totalLimit) * 100
        );

        // Update last updated timestamp
        rateLimitInfo.lastUpdated = new Date();

        // Update database
        const db = require('../config/database');
        await db.query(
          `UPDATE rate_limit_tracking 
           SET total_limit = $1, remaining = $2, reset = $3, last_updated = $4
           WHERE credential_id = $5`,
          [
            rateLimitInfo.totalLimit,
            rateLimitInfo.remaining,
            rateLimitInfo.reset,
            rateLimitInfo.lastUpdated,
            credentialId,
          ]
        );

        // Update cache
        await this.redis.setex(
          cacheKey,
          this.CACHE_TTL,
          JSON.stringify(rateLimitInfo)
        );

        logger.info(`Updated rate limit for credential ${credentialId} from response headers`);
      }
    } catch (error) {
      logger.error(`Error updating rate limit from response for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Reset rate limit quota after reset time
   * @param {string} credentialId - The credential ID
   * @returns {Promise<void>}
   */
  async resetRateLimit(credentialId) {
    try {
      const cacheKey = `rate_limit:${credentialId}`;

      // Get current rate limit info
      const rateLimitInfo = await this.getRateLimitInfo(credentialId);

      if (!rateLimitInfo) {
        logger.warn(`No rate limit info found for credential ${credentialId}`);
        return;
      }

      // Reset remaining to total limit
      rateLimitInfo.remaining = rateLimitInfo.totalLimit;
      rateLimitInfo.percentageUsed = 0;
      rateLimitInfo.lastUpdated = new Date();

      // Calculate new reset time (typically 24 hours from now)
      const newResetTime = new Date();
      newResetTime.setHours(newResetTime.getHours() + 24);
      rateLimitInfo.reset = newResetTime;

      // Update database
      const db = require('../config/database');
      await db.query(
        `UPDATE rate_limit_tracking 
         SET remaining = $1, reset = $2, last_updated = $3
         WHERE credential_id = $4`,
        [
          rateLimitInfo.remaining,
          rateLimitInfo.reset,
          rateLimitInfo.lastUpdated,
          credentialId,
        ]
      );

      // Update cache
      await this.redis.setex(
        cacheKey,
        this.CACHE_TTL,
        JSON.stringify(rateLimitInfo)
      );

      logger.info(`Reset rate limit for credential ${credentialId}`);
    } catch (error) {
      logger.error(`Error resetting rate limit for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Initialize rate limit tracking for a new credential
   * @param {string} credentialId - The credential ID
   * @param {string} platform - The social platform
   * @param {number} totalLimit - The total rate limit quota
   * @returns {Promise<void>}
   */
  async initializeRateLimit(credentialId, platform, totalLimit) {
    try {
      const db = require('../config/database');
      const now = new Date();
      const resetTime = new Date();
      resetTime.setHours(resetTime.getHours() + 24);

      // Insert into database
      await db.query(
        `INSERT INTO rate_limit_tracking 
         (credential_id, platform, total_limit, remaining, reset, last_updated)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (credential_id) DO UPDATE SET
         total_limit = $3, remaining = $4, reset = $5, last_updated = $6`,
        [credentialId, platform, totalLimit, totalLimit, resetTime, now]
      );

      // Cache the result
      const rateLimitInfo = {
        credentialId,
        platform,
        totalLimit,
        remaining: totalLimit,
        reset: resetTime,
        resetInSeconds: Math.ceil((resetTime - now) / 1000),
        percentageUsed: 0,
        lastUpdated: now,
        warningThreshold: this.WARNING_THRESHOLD,
      };

      const cacheKey = `rate_limit:${credentialId}`;
      await this.redis.setex(
        cacheKey,
        this.CACHE_TTL,
        JSON.stringify(rateLimitInfo)
      );

      logger.info(`Initialized rate limit for credential ${credentialId} on platform ${platform}`);
    } catch (error) {
      logger.error(`Error initializing rate limit for credential ${credentialId}:`, error);
      throw error;
    }
  }

  /**
   * Get rate limit summary for all credentials
   * @param {string} userId - The user ID
   * @returns {Promise<Array>} - Array of rate limit info for all credentials
   */
  async getRateLimitSummary(userId) {
    try {
      const db = require('../config/database');

      // Get all credentials for user
      const result = await db.query(
        `SELECT c.id, c.platform, r.total_limit, r.remaining, r.reset, r.last_updated
         FROM credentials c
         LEFT JOIN rate_limit_tracking r ON c.id = r.credential_id
         WHERE c.user_id = $1
         ORDER BY c.platform, c.created_at DESC`,
        [userId]
      );

      const summary = result.rows.map(row => ({
        credentialId: row.id,
        platform: row.platform,
        totalLimit: row.total_limit || 0,
        remaining: row.remaining || 0,
        reset: row.reset ? new Date(row.reset) : null,
        percentageUsed: row.total_limit ? Math.round(
          ((row.total_limit - row.remaining) / row.total_limit) * 100
        ) : 0,
        lastUpdated: row.last_updated ? new Date(row.last_updated) : null,
        warningThreshold: this.WARNING_THRESHOLD,
      }));

      return summary;
    } catch (error) {
      logger.error(`Error getting rate limit summary for user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Clear cache for a credential
   * @param {string} credentialId - The credential ID
   * @returns {Promise<void>}
   */
  async clearCache(credentialId) {
    try {
      const cacheKey = `rate_limit:${credentialId}`;
      await this.redis.del(cacheKey);
      logger.info(`Cleared cache for credential ${credentialId}`);
    } catch (error) {
      logger.error(`Error clearing cache for credential ${credentialId}:`, error);
      throw error;
    }
  }
}

module.exports = RateLimitMonitor;
