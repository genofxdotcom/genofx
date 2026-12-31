/**
 * Abuse Detection Middleware
 * Tracks and prevents abuse patterns:
 * - Failed authentication attempts
 * - Failed connector tests
 * - Rapid credential creation
 * - Account lockout after N failures
 * - Alerts to workspace admins
 * 
 * Validates: Requirements 7.4, 7.5, 7.6
 */

const RedisService = require('../services/RedisService');
const { log } = require('../utils/logger');

// In-memory fallback store
const inMemoryStore = {
  failedAttempts: new Map(),
  lockedAccounts: new Map(),
  suspiciousActivity: new Map(),
};

// Configuration
const ABUSE_CONFIG = {
  MAX_FAILED_AUTH_ATTEMPTS: 5,
  MAX_FAILED_CONNECTOR_TESTS: 10,
  RAPID_CREDENTIAL_CREATION_THRESHOLD: 5, // 5 credentials in 5 minutes
  RAPID_CREDENTIAL_CREATION_WINDOW: 5 * 60 * 1000, // 5 minutes
  LOCKOUT_DURATION: 30 * 60 * 1000, // 30 minutes
  FAILED_ATTEMPTS_WINDOW: 15 * 60 * 1000, // 15 minutes
  BACKOFF_BASE: 1000, // 1 second
  BACKOFF_MAX: 60 * 1000, // 60 seconds
};

/**
 * Calculate exponential backoff time
 * Validates: Requirement 7.4
 */
function calculateExponentialBackoff(failureCount) {
  const backoffMs = Math.min(
    ABUSE_CONFIG.BACKOFF_BASE * Math.pow(2, failureCount - 1),
    ABUSE_CONFIG.BACKOFF_MAX
  );
  return backoffMs;
}

/**
 * Get Redis key for tracking
 */
function getTrackingKey(type, identifier) {
  return `abuse:${type}:${identifier}`;
}

/**
 * Record failed attempt
 */
async function recordFailedAttempt(type, identifier, reason) {
  const key = getTrackingKey(type, identifier);
  const now = Date.now();

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      // Increment counter
      const count = await redisClient.incr(key);
      
      if (count === 1) {
        // First attempt, set expiration
        await redisClient.expire(key, Math.ceil(ABUSE_CONFIG.FAILED_ATTEMPTS_WINDOW / 1000));
      }

      // Store attempt details
      const detailsKey = `${key}:details`;
      await redisClient.lpush(detailsKey, JSON.stringify({
        timestamp: now,
        reason,
      }));
      await redisClient.expire(detailsKey, Math.ceil(ABUSE_CONFIG.FAILED_ATTEMPTS_WINDOW / 1000));

      return count;
    }
  } catch (error) {
    log.warn('Redis failed attempt recording failed, using in-memory', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  const store = inMemoryStore.failedAttempts;
  let data = store.get(identifier);
  if (!data) {
    data = {
      count: 0,
      attempts: [],
      resetTime: now + ABUSE_CONFIG.FAILED_ATTEMPTS_WINDOW,
    };
    store.set(identifier, data);
  }

  // Clean up old attempts
  data.attempts = data.attempts.filter(
    attempt => now - attempt.timestamp < ABUSE_CONFIG.FAILED_ATTEMPTS_WINDOW
  );

  data.count = data.attempts.length + 1;
  data.attempts.push({ timestamp: now, reason });

  return data.count;
}

/**
 * Get failed attempt count
 */
async function getFailedAttemptCount(type, identifier) {
  const key = getTrackingKey(type, identifier);

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      const count = await redisClient.get(key);
      return parseInt(count || '0', 10);
    }
  } catch (error) {
    log.warn('Redis failed attempt count retrieval failed', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  const data = inMemoryStore.failedAttempts.get(identifier);
  if (!data) return 0;

  const now = Date.now();
  const recentAttempts = data.attempts.filter(
    attempt => now - attempt.timestamp < ABUSE_CONFIG.FAILED_ATTEMPTS_WINDOW
  );

  return recentAttempts.length;
}

/**
 * Lock account due to abuse
 */
async function lockAccount(userId, workspaceId, reason) {
  const lockKey = `abuse:lock:${userId}`;
  const now = Date.now();

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      await redisClient.setex(
        lockKey,
        Math.ceil(ABUSE_CONFIG.LOCKOUT_DURATION / 1000),
        JSON.stringify({
          reason,
          lockedAt: now,
          workspaceId,
        })
      );
      return true;
    }
  } catch (error) {
    log.warn('Redis account lock failed, using in-memory', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  inMemoryStore.lockedAccounts.set(userId, {
    reason,
    lockedAt: now,
    unlocksAt: now + ABUSE_CONFIG.LOCKOUT_DURATION,
    workspaceId,
  });

  return true;
}

/**
 * Check if account is locked
 */
async function isAccountLocked(userId) {
  const lockKey = `abuse:lock:${userId}`;

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      const lockData = await redisClient.get(lockKey);
      return lockData ? JSON.parse(lockData) : null;
    }
  } catch (error) {
    log.warn('Redis account lock check failed', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  const lockData = inMemoryStore.lockedAccounts.get(userId);
  if (!lockData) return null;

  const now = Date.now();
  if (now > lockData.unlocksAt) {
    inMemoryStore.lockedAccounts.delete(userId);
    return null;
  }

  return lockData;
}

/**
 * Record suspicious activity
 */
async function recordSuspiciousActivity(userId, workspaceId, activityType, details) {
  const key = `abuse:suspicious:${workspaceId}`;
  const now = Date.now();

  const activity = {
    userId,
    activityType,
    details,
    timestamp: now,
  };

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      await redisClient.lpush(key, JSON.stringify(activity));
      await redisClient.expire(key, 24 * 60 * 60); // Keep for 24 hours
      return true;
    }
  } catch (error) {
    log.warn('Redis suspicious activity recording failed', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  let activities = inMemoryStore.suspiciousActivity.get(workspaceId);
  if (!activities) {
    activities = [];
    inMemoryStore.suspiciousActivity.set(workspaceId, activities);
  }

  activities.push(activity);
  // Keep only last 100 activities
  if (activities.length > 100) {
    activities.shift();
  }

  return true;
}

/**
 * Get suspicious activities for workspace
 */
async function getSuspiciousActivities(workspaceId, limit = 50) {
  const key = `abuse:suspicious:${workspaceId}`;

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      const activities = await redisClient.lrange(key, 0, limit - 1);
      return activities.map(activity => JSON.parse(activity));
    }
  } catch (error) {
    log.warn('Redis suspicious activities retrieval failed', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  const activities = inMemoryStore.suspiciousActivity.get(workspaceId) || [];
  return activities.slice(0, limit);
}

/**
 * Check for rapid credential creation
 */
async function checkRapidCredentialCreation(userId, workspaceId) {
  const key = `abuse:credentials:${userId}`;
  const now = Date.now();

  try {
    const redisClient = RedisService.getClient();
    if (redisClient && redisClient.isReady) {
      const count = await redisClient.incr(key);
      
      if (count === 1) {
        await redisClient.expire(
          key,
          Math.ceil(ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_WINDOW / 1000)
        );
      }

      const isRapid = count > ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_THRESHOLD;
      
      if (isRapid) {
        await recordSuspiciousActivity(
          userId,
          workspaceId,
          'rapid_credential_creation',
          { count, threshold: ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_THRESHOLD }
        );
      }

      return { count, isRapid };
    }
  } catch (error) {
    log.warn('Redis rapid credential check failed', {
      error: error.message,
    });
  }

  // Fallback to in-memory
  let data = inMemoryStore.failedAttempts.get(`cred:${userId}`);
  if (!data) {
    data = {
      count: 0,
      resetTime: now + ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_WINDOW,
    };
    inMemoryStore.failedAttempts.set(`cred:${userId}`, data);
  }

  data.count++;
  const isRapid = data.count > ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_THRESHOLD;

  if (isRapid) {
    recordSuspiciousActivity(
      userId,
      workspaceId,
      'rapid_credential_creation',
      { count: data.count, threshold: ABUSE_CONFIG.RAPID_CREDENTIAL_CREATION_THRESHOLD }
    );
  }

  return { count: data.count, isRapid };
}

/**
 * Middleware to detect failed authentication attempts
 */
function detectFailedAuthAttempts() {
  return async (req, res, next) => {
    // Capture original send to intercept response
    const originalSend = res.send;

    res.send = function(data) {
      // Check if this is a failed auth response
      if (res.statusCode === 401 || res.statusCode === 403) {
        const userId = req.body?.email || req.body?.username || 'unknown';
        const workspaceId = req.headers['x-workspace-id'];

        recordFailedAttempt('auth', userId, 'failed_authentication').then(count => {
          if (count >= ABUSE_CONFIG.MAX_FAILED_AUTH_ATTEMPTS) {
            lockAccount(userId, workspaceId, 'Too many failed authentication attempts');
            log.warn('Account locked due to failed auth attempts', {
              userId,
              count,
              workspaceId,
            });
          }
        }).catch(error => {
          log.error('Error recording failed auth attempt', { error: error.message });
        });
      }

      return originalSend.call(this, data);
    };

    next();
  };
}

/**
 * Middleware to check if account is locked
 */
function checkAccountLock() {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return next();
      }

      const lockData = await isAccountLocked(userId);
      if (lockData) {
        const remainingTime = Math.ceil(
          (lockData.unlocksAt - Date.now()) / 1000
        );

        log.warn('Locked account attempted access', {
          userId,
          reason: lockData.reason,
          remainingTime,
        });

        return res.status(403).json({
          error: 'Account is locked due to suspicious activity',
          code: 'ACCOUNT_LOCKED',
          reason: lockData.reason,
          unlocksAt: lockData.unlocksAt,
          remainingSeconds: remainingTime,
        });
      }

      next();
    } catch (error) {
      log.error('Account lock check error', {
        error: error.message,
        userId: req.user?.id,
      });
      next();
    }
  };
}

module.exports = {
  recordFailedAttempt,
  getFailedAttemptCount,
  lockAccount,
  isAccountLocked,
  recordSuspiciousActivity,
  getSuspiciousActivities,
  checkRapidCredentialCreation,
  calculateExponentialBackoff,
  detectFailedAuthAttempts,
  checkAccountLock,
  ABUSE_CONFIG,
};
