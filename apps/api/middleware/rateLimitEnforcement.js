/**
 * Rate Limit Enforcement Middleware
 * Checks rate limits before API calls and enforces quotas
 * Implements automatic fallback to GenOfX credentials on rate limit exceeded
 */

const RateLimitMonitor = require('../services/rateLimitMonitorService');
const CredentialsService = require('../services/credentialsService');
const logger = require('../utils/logger');

const rateLimitMonitor = new RateLimitMonitor();
const credentialsService = new CredentialsService();

/**
 * Middleware to check rate limit before API call
 * Attaches rate limit info to request object
 * Returns 429 if rate limit exceeded
 */
const checkRateLimitMiddleware = async (req, res, next) => {
  try {
    const { credentialId } = req.body || req.query || req.params;

    if (!credentialId) {
      // No credential specified, skip rate limit check
      return next();
    }

    // Check if credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT id, user_id, platform FROM credentials WHERE id = $1',
      [credentialId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    const credential = credResult.rows[0];

    // Verify credential belongs to authenticated user
    if (req.user && credential.user_id !== req.user.id) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'You do not have access to this credential',
      });
    }

    // Check rate limit
    const hasQuota = await rateLimitMonitor.checkRateLimit(credentialId);

    if (!hasQuota) {
      // Rate limit exceeded
      const resetTime = await rateLimitMonitor.getResetTime(credentialId);
      const resetInSeconds = Math.ceil((resetTime - new Date()) / 1000);

      logger.warn(`Rate limit exceeded for credential ${credentialId}`);

      // Try to fallback to GenOfX credentials
      const fallbackResult = await attemptFallback(req.user.id, credential.platform);

      if (fallbackResult.success) {
        // Fallback successful, attach fallback info to request
        req.rateLimitFallback = {
          originalCredentialId: credentialId,
          fallbackCredentialId: fallbackResult.credentialId,
          platform: credential.platform,
          message: 'Switched to GenOfX credentials due to rate limit',
        };

        // Log fallback event
        await logRateLimitEvent(req.user.id, credentialId, 'FALLBACK_TRIGGERED', {
          fallbackCredentialId: fallbackResult.credentialId,
          resetInSeconds,
        });

        // Notify user (in production, this would send a notification)
        logger.info(`Fallback to GenOfX credentials for user ${req.user.id}`);

        return next();
      } else {
        // Fallback failed, return rate limit error
        return res.status(429).json({
          error: 'RATE_LIMIT_EXCEEDED',
          message: `Rate limit exceeded. Quota resets at ${resetTime.toISOString()}`,
          resetAt: resetTime.toISOString(),
          resetInSeconds,
          credentialId,
          platform: credential.platform,
        });
      }
    }

    // Attach rate limit info to request for later use
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);
    req.rateLimitInfo = {
      credentialId,
      ...rateLimitInfo,
    };

    // Log rate limit check
    await logRateLimitEvent(req.user.id, credentialId, 'RATE_LIMIT_CHECK', {
      hasQuota: true,
      remaining: rateLimitInfo.remaining,
      percentageUsed: rateLimitInfo.percentageUsed,
    });

    next();
  } catch (error) {
    logger.error('Error in rate limit enforcement middleware:', error);
    // Don't block request on middleware error, just log it
    next();
  }
};

/**
 * Middleware to track API call after successful response
 * Updates rate limit info from response headers
 */
const trackApiCallMiddleware = async (req, res, next) => {
  try {
    const { credentialId } = req.body || req.query || req.params;

    if (!credentialId || !req.user) {
      return next();
    }

    // Intercept response to track API call
    const originalSend = res.send;

    res.send = function(data) {
      // Track API call
      (async () => {
        try {
          // Track the call
          await rateLimitMonitor.trackApiCall(credentialId, req.user.id);

          // Update from response headers if available
          if (res.headers) {
            await rateLimitMonitor.updateRateLimitFromResponse(credentialId, res.headers);
          }

          logger.info(`Tracked API call for credential ${credentialId}`);
        } catch (error) {
          logger.error('Error tracking API call:', error);
        }
      })();

      // Call original send
      return originalSend.call(this, data);
    };

    next();
  } catch (error) {
    logger.error('Error in track API call middleware:', error);
    next();
  }
};

/**
 * Attempt to fallback to GenOfX credentials
 * @param {string} userId - The user ID
 * @param {string} platform - The social platform
 * @returns {Promise<{success: boolean, credentialId?: string}>}
 */
async function attemptFallback(userId, platform) {
  try {
    // Check if GenOfX credentials are available for this platform
    const db = require('../config/database');

    // Look for GenOfX-provided credentials (marked with is_genofx_provided flag)
    const result = await db.query(
      `SELECT id FROM credentials 
       WHERE user_id = $1 AND platform = $2 AND is_genofx_provided = true
       LIMIT 1`,
      [userId, platform]
    );

    if (result.rows.length > 0) {
      return {
        success: true,
        credentialId: result.rows[0].id,
      };
    }

    return {
      success: false,
    };
  } catch (error) {
    logger.error('Error attempting fallback:', error);
    return {
      success: false,
    };
  }
}

/**
 * Log rate limit event for audit trail
 * @param {string} userId - The user ID
 * @param {string} credentialId - The credential ID
 * @param {string} action - The action (RATE_LIMIT_CHECK, FALLBACK_TRIGGERED, etc.)
 * @param {Object} details - Additional details
 */
async function logRateLimitEvent(userId, credentialId, action, details = {}) {
  try {
    const db = require('../config/database');

    await db.query(
      `INSERT INTO credential_audit_logs 
       (credential_id, user_id, action, details, timestamp)
       VALUES ($1, $2, $3, $4, $5)`,
      [credentialId, userId, action, JSON.stringify(details), new Date()]
    );
  } catch (error) {
    logger.error('Error logging rate limit event:', error);
  }
}

/**
 * Middleware to notify user of rate limit warnings
 * Sends notification when usage >= 80%
 */
const rateLimitWarningMiddleware = async (req, res, next) => {
  try {
    const { credentialId } = req.body || req.query || req.params;

    if (!credentialId || !req.user) {
      return next();
    }

    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    if (rateLimitInfo && rateLimitInfo.percentageUsed >= 80) {
      // Attach warning to response
      res.locals.rateLimitWarning = {
        message: `You are using ${rateLimitInfo.percentageUsed}% of your rate limit quota`,
        percentageUsed: rateLimitInfo.percentageUsed,
        remaining: rateLimitInfo.remaining,
        total: rateLimitInfo.totalLimit,
        resetAt: rateLimitInfo.reset.toISOString(),
      };

      // Log warning event
      await logRateLimitEvent(req.user.id, credentialId, 'RATE_LIMIT_WARNING', {
        percentageUsed: rateLimitInfo.percentageUsed,
      });

      logger.warn(`Rate limit warning for credential ${credentialId}: ${rateLimitInfo.percentageUsed}% used`);
    }

    next();
  } catch (error) {
    logger.error('Error in rate limit warning middleware:', error);
    next();
  }
};

/**
 * Middleware to handle rate limit exceeded errors
 * Provides detailed error response with reset time
 */
const rateLimitErrorHandler = (err, req, res, next) => {
  if (err.code === 'RATE_LIMIT_EXCEEDED') {
    const resetTime = err.resetTime || new Date(Date.now() + 3600000);
    const resetInSeconds = Math.ceil((resetTime - new Date()) / 1000);

    return res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: `Rate limit exceeded. Quota resets in ${resetInSeconds} seconds`,
      resetAt: resetTime.toISOString(),
      resetInSeconds,
      credentialId: err.credentialId,
      platform: err.platform,
      fallbackAvailable: err.fallbackAvailable || false,
    });
  }

  next(err);
};

module.exports = {
  checkRateLimitMiddleware,
  trackApiCallMiddleware,
  rateLimitWarningMiddleware,
  rateLimitErrorHandler,
  attemptFallback,
  logRateLimitEvent,
};
