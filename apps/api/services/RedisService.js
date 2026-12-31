/**
 * Redis/Valkey Service — ENABLED
 * 
 * Connects to Valkey (Redis-compatible) on localhost:6379.
 * Provides caching, pub/sub, sessions, presence, and rate limiting.
 */

const Redis = require('ioredis');
const { log } = require('../utils/logger');

class RedisService {
  constructor() {
    this.client = null;
    this.subscriber = null;
    this.publisher = null;
    this._connected = false;
  }

  async connect() {
    if (this._connected) return true;
    if (process.env.REDIS_ENABLED === 'false') {
      log.info('Redis disabled via REDIS_ENABLED=false');
      return false;
    }
    try {
      const opts = {
        host: process.env.REDIS_HOST || '127.0.0.1',
        port: parseInt(process.env.REDIS_PORT || '6379', 10),
        password: process.env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 3,
        retryStrategy: (times) => Math.min(times * 200, 5000),
        lazyConnect: false,
        enableOfflineQueue: true,
      };

      this.client = new Redis(opts);
      this.subscriber = new Redis(opts);
      this.publisher = new Redis(opts);

      // Wait for connection
      await new Promise((resolve, reject) => {
        this.client.on('ready', resolve);
        this.client.on('error', reject);
        setTimeout(() => reject(new Error('Valkey connection timeout')), 5000);
      });

      this._connected = true;
      log.info('Valkey connected', { host: opts.host, port: opts.port });
      return true;
    } catch (error) {
      log.warn('Valkey connection failed — running without cache', { error: error.message });
      this.client = null;
      this.subscriber = null;
      this.publisher = null;
      this._connected = false;
      return false;
    }
  }

  /** @returns {boolean} Whether the service is connected */
  get connected() { return this._connected && this.client !== null; }

  // ============================================================================
  // CACHING
  // ============================================================================

  /**
   * Get cached value
   */
  async get(key) {
    try {
      if (!this.client) return null;
      const value = await this.client.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      log.error('Redis get error', { key, error: error.message });
      return null;
    }
  }

  /**
   * Set cached value with TTL
   */
  async set(key, value, ttlSeconds = 3600) {
    try {
      if (!this.client) return false;
      await this.client.setex(key, ttlSeconds, JSON.stringify(value));
      return true;
    } catch (error) {
      log.error('Redis set error', { key, ttlSeconds, error: error.message });
      return false;
    }
  }

  /**
   * Delete cache key
   */
  async delete(key) {
    try {
      if (!this.client) return false;
      await this.client.del(key);
      return true;
    } catch (error) {
      log.error('Redis delete error', { key, error: error.message });
      return false;
    }
  }

  /**
   * Clear pattern cache (e.g., "board:*")
   */
  async clearPattern(pattern) {
    try {
      if (!this.client) return false;
      const keys = await this.client.keys(pattern);
      if (keys.length > 0) {
        await this.client.del(keys);
      }
      return true;
    } catch (error) {
      log.error('Redis clear pattern error', { pattern, error: error.message });
      return false;
    }
  }

  /**
   * Get cache key for board
   */
  getBoardCacheKey(boardId) {
    return `board:${boardId}`;
  }

  /**
   * Get cache key for cards
   */
  getCardsCacheKey(boardId) {
    return `cards:${boardId}`;
  }

  /**
   * Get cache key for columns
   */
  getColumnsCacheKey(boardId) {
    return `columns:${boardId}`;
  }

  // ============================================================================
  // PUB/SUB (Real-time Updates)
  // ============================================================================

  /**
   * Subscribe to channel
   */
  async subscribe(channel, callback) {
    try {
      if (!this.subscriber) return false;
      
      await this.subscriber.subscribe(channel);
      this.subscriber.on('message', (ch, message) => {
        if (ch !== channel) return;
        try {
          const data = JSON.parse(message);
          callback(data);
        } catch (error) {
          log.error('Valkey message parse error', { channel, error: error.message });
        }
      });

      log.debug('Subscribed to Valkey channel', { channel });
      return true;
    } catch (error) {
      log.error('Valkey subscribe error', { channel, error: error.message });
      return false;
    }
  }

  /**
   * Unsubscribe from channel
   */
  async unsubscribe(channel) {
    try {
      if (!this.subscriber) return false;
      await this.subscriber.unsubscribe(channel);
      log.debug('Unsubscribed from Redis channel', { channel });
      return true;
    } catch (error) {
      log.error('Redis unsubscribe error', { channel, error: error.message });
      return false;
    }
  }

  /**
   * Publish message to channel
   */
  async publish(channel, message) {
    try {
      if (!this.publisher) return false;
      await this.publisher.publish(channel, JSON.stringify(message));
      return true;
    } catch (error) {
      log.error('Redis publish error', { channel, error: error.message });
      return false;
    }
  }

  // ============================================================================
  // REAL-TIME CHANNELS
  // ============================================================================

  /**
   * Get board channel name
   */
  getBoardChannel(boardId) {
    return `board:${boardId}:updates`;
  }

  /**
   * Get card channel name
   */
  getCardChannel(cardId) {
    return `card:${cardId}:updates`;
  }

  /**
   * Get user notifications channel
   */
  getUserChannel(userId) {
    return `user:${userId}:notifications`;
  }

  /**
   * Publish board update
   */
  async publishBoardUpdate(boardId, action, data) {
    return this.publish(this.getBoardChannel(boardId), {
      action,
      data,
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Publish card update
   */
  async publishCardUpdate(cardId, action, data) {
    return this.publish(this.getCardChannel(cardId), {
      action,
      data,
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Send user notification
   */
  async notifyUser(userId, notification) {
    return this.publish(this.getUserChannel(userId), {
      type: 'notification',
      ...notification,
      timestamp: new Date().toISOString()
    });
  }

  // ============================================================================
  // SESSIONS & PRESENCE
  // ============================================================================

  /**
   * Set user session
   */
  async setUserSession(userId, sessionData, ttlSeconds = 86400) {
    const key = `session:${userId}`;
    return this.set(key, sessionData, ttlSeconds);
  }

  /**
   * Get user session
   */
  async getUserSession(userId) {
    const key = `session:${userId}`;
    return this.get(key);
  }

  /**
   * Clear user session
   */
  async clearUserSession(userId) {
    const key = `session:${userId}`;
    return this.delete(key);
  }

  /**
   * Set user presence
   */
  async setUserPresence(userId, boardId, presence, ttlSeconds = 300) {
    const key = `presence:${boardId}:${userId}`;
    return this.set(key, presence, ttlSeconds);
  }

  /**
   * Get board presence
   */
  async getBoardPresence(boardId) {
    try {
      if (!this.client) return [];
      const pattern = `presence:${boardId}:*`;
      const keys = await this.client.keys(pattern);
      
      const presence = [];
      for (const key of keys) {
        const data = await this.get(key);
        if (data) {
          presence.push(data);
        }
      }
      
      return presence;
    } catch (error) {
      log.error('Redis get presence error', { boardId, error: error.message });
      return [];
    }
  }

  /**
   * Remove user presence
   */
  async removeUserPresence(userId, boardId) {
    const key = `presence:${boardId}:${userId}`;
    return this.delete(key);
  }

  // ============================================================================
  // HELPERS
  // ============================================================================

  /**
   * Increment counter
   */
  async increment(key) {
    try {
      if (!this.client) return 0;
      return await this.client.incr(key);
    } catch (error) {
      log.error('Redis increment error', { key, error: error.message });
      return 0;
    }
  }

  /**
   * Add to set
   */
  async addToSet(key, value) {
    try {
      if (!this.client) return false;
      await this.client.sadd(key, value);
      return true;
    } catch (error) {
      log.error('Redis add to set error', { key, error: error.message });
      return false;
    }
  }

  /**
   * Get set members
   */
  async getSetMembers(key) {
    try {
      if (!this.client) return [];
      return await this.client.smembers(key);
    } catch (error) {
      log.error('Redis get set members error', { key, error: error.message });
      return [];
    }
  }

  /**
   * Close connection
   */
  async disconnect() {
    try {
      if (this.client) await this.client.quit();
      if (this.subscriber) await this.subscriber.quit();
      if (this.publisher) await this.publisher.quit();
      this._connected = false;
      log.info('Valkey disconnected');
    } catch (error) {
      log.error('Valkey disconnect error', { error: error.message });
    }
  }

  /**
   * Get the raw ioredis client (for connect-redis, etc.)
   */
  getClient() {
    return this.client;
  }

  // ============================================================================
  // RATE LIMITING (Valkey-backed sliding window)
  // ============================================================================

  /**
   * Sliding window rate limiter using Valkey sorted sets.
   * @param {string} key - Rate limit key (e.g., "rl:42:post")
   * @param {number} windowMs - Time window in milliseconds
   * @param {number} max - Maximum allowed actions in window
   * @returns {{ allowed: boolean, remaining: number, retryAfter?: number }}
   */
  async checkRateLimit(key, windowMs, max) {
    if (!this.client) {
      return { allowed: true, remaining: max }; // fail-open if Valkey is down
    }
    try {
      const now = Date.now();
      const windowStart = now - windowMs;
      const pipeline = this.client.pipeline();
      pipeline.zremrangebyscore(key, 0, windowStart); // remove expired
      pipeline.zadd(key, now, `${now}:${Math.random()}`); // add current
      pipeline.zcard(key); // count in window
      pipeline.pexpire(key, windowMs); // auto-expire key
      const results = await pipeline.exec();
      const count = results[2][1]; // zcard result

      if (count > max) {
        // Over limit — remove the entry we just added
        await this.client.zremrangebyscore(key, now, now);
        const oldest = await this.client.zrange(key, 0, 0, 'WITHSCORES');
        const retryAfter = oldest.length >= 2
          ? Math.ceil((parseInt(oldest[1]) + windowMs - now) / 1000)
          : Math.ceil(windowMs / 1000);
        return { allowed: false, remaining: 0, retryAfter };
      }

      return { allowed: true, remaining: max - count };
    } catch (error) {
      log.error('Valkey rate limit error', { key, error: error.message });
      return { allowed: true, remaining: max }; // fail-open
    }
  }
}

module.exports = new RedisService();
