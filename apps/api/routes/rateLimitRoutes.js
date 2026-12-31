/**
 * Rate Limit API Routes
 * Endpoints for retrieving and monitoring rate limit information
 */

const express = require('express');
const router = express.Router();
const RateLimitMonitor = require('../services/rateLimitMonitorService');
const { authenticateToken } = require('../middleware/auth');
const logger = require('../utils/logger');

const rateLimitMonitor = new RateLimitMonitor();

/**
 * GET /api/credentials/{id}/rate-limits
 * Get current rate limit info for a specific credential
 * Returns: { rateLimitInfo: RateLimitInfo }
 */
router.get('/credentials/:credentialId/rate-limits', authenticateToken, async (req, res) => {
  try {
    const { credentialId } = req.params;
    const userId = req.user.id;

    // Verify credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT id FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    // Get rate limit info
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    if (!rateLimitInfo) {
      return res.status(404).json({
        error: 'RATE_LIMIT_INFO_NOT_FOUND',
        message: 'Rate limit information not found for this credential',
      });
    }

    // Add warning flag if approaching limit
    const warning = rateLimitInfo.percentageUsed >= rateLimitInfo.warningThreshold;

    res.json({
      rateLimitInfo: {
        ...rateLimitInfo,
        warning,
        resetInSeconds: Math.ceil((rateLimitInfo.reset - new Date()) / 1000),
      },
    });

    logger.info(`Retrieved rate limit info for credential ${credentialId}`);
  } catch (error) {
    logger.error('Error retrieving rate limit info:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to retrieve rate limit information',
    });
  }
});

/**
 * GET /api/rate-limits/summary
 * Get rate limit summary for all credentials of authenticated user
 * Returns: { summary: Array<RateLimitInfo> }
 */
router.get('/rate-limits/summary', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Get rate limit summary for all user credentials
    const summary = await rateLimitMonitor.getRateLimitSummary(userId);

    // Add warning flags and calculate reset times
    const enrichedSummary = summary.map(info => ({
      ...info,
      warning: info.percentageUsed >= info.warningThreshold,
      resetInSeconds: info.reset ? Math.ceil((info.reset - new Date()) / 1000) : null,
    }));

    // Sort by percentage used (highest first)
    enrichedSummary.sort((a, b) => b.percentageUsed - a.percentageUsed);

    // Highlight credentials near limit
    const nearLimit = enrichedSummary.filter(info => info.percentageUsed >= 80);
    const normal = enrichedSummary.filter(info => info.percentageUsed < 80);

    res.json({
      summary: enrichedSummary,
      stats: {
        total: enrichedSummary.length,
        nearLimit: nearLimit.length,
        normal: normal.length,
        averageUsage: enrichedSummary.length > 0
          ? Math.round(enrichedSummary.reduce((sum, info) => sum + info.percentageUsed, 0) / enrichedSummary.length)
          : 0,
      },
    });

    logger.info(`Retrieved rate limit summary for user ${userId}`);
  } catch (error) {
    logger.error('Error retrieving rate limit summary:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to retrieve rate limit summary',
    });
  }
});

/**
 * POST /api/rate-limits/{credentialId}/check
 * Check if credential has remaining quota
 * Returns: { hasQuota: boolean, rateLimitInfo: RateLimitInfo }
 */
router.post('/rate-limits/:credentialId/check', authenticateToken, async (req, res) => {
  try {
    const { credentialId } = req.params;
    const userId = req.user.id;

    // Verify credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT id FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    // Check rate limit
    const hasQuota = await rateLimitMonitor.checkRateLimit(credentialId);
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    res.json({
      hasQuota,
      rateLimitInfo: rateLimitInfo ? {
        ...rateLimitInfo,
        warning: rateLimitInfo.percentageUsed >= rateLimitInfo.warningThreshold,
        resetInSeconds: Math.ceil((rateLimitInfo.reset - new Date()) / 1000),
      } : null,
    });

    logger.info(`Checked rate limit for credential ${credentialId}. Has quota: ${hasQuota}`);
  } catch (error) {
    logger.error('Error checking rate limit:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to check rate limit',
    });
  }
});

/**
 * POST /api/rate-limits/{credentialId}/track
 * Track an API call for a credential
 * Returns: { success: boolean, rateLimitInfo: RateLimitInfo }
 */
router.post('/rate-limits/:credentialId/track', authenticateToken, async (req, res) => {
  try {
    const { credentialId } = req.params;
    const userId = req.user.id;

    // Verify credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT platform FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    const platform = credResult.rows[0].platform;

    // Track API call
    await rateLimitMonitor.trackApiCall(credentialId, platform);
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    res.json({
      success: true,
      rateLimitInfo: rateLimitInfo ? {
        ...rateLimitInfo,
        warning: rateLimitInfo.percentageUsed >= rateLimitInfo.warningThreshold,
        resetInSeconds: Math.ceil((rateLimitInfo.reset - new Date()) / 1000),
      } : null,
    });

    logger.info(`Tracked API call for credential ${credentialId}`);
  } catch (error) {
    logger.error('Error tracking API call:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to track API call',
    });
  }
});

/**
 * POST /api/rate-limits/{credentialId}/update-from-headers
 * Update rate limit info from API response headers
 * Request: { headers: Object }
 * Returns: { success: boolean, rateLimitInfo: RateLimitInfo }
 */
router.post('/rate-limits/:credentialId/update-from-headers', authenticateToken, async (req, res) => {
  try {
    const { credentialId } = req.params;
    const { headers } = req.body;
    const userId = req.user.id;

    if (!headers || typeof headers !== 'object') {
      return res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Headers object is required',
      });
    }

    // Verify credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT id FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    // Update rate limit from headers
    await rateLimitMonitor.updateRateLimitFromResponse(credentialId, headers);
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    res.json({
      success: true,
      rateLimitInfo: rateLimitInfo ? {
        ...rateLimitInfo,
        warning: rateLimitInfo.percentageUsed >= rateLimitInfo.warningThreshold,
        resetInSeconds: Math.ceil((rateLimitInfo.reset - new Date()) / 1000),
      } : null,
    });

    logger.info(`Updated rate limit from headers for credential ${credentialId}`);
  } catch (error) {
    logger.error('Error updating rate limit from headers:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to update rate limit from headers',
    });
  }
});

/**
 * POST /api/rate-limits/{credentialId}/reset
 * Manually reset rate limit quota (admin only)
 * Returns: { success: boolean, rateLimitInfo: RateLimitInfo }
 */
router.post('/rate-limits/:credentialId/reset', authenticateToken, async (req, res) => {
  try {
    const { credentialId } = req.params;
    const userId = req.user.id;

    // Verify credential belongs to user
    const db = require('../config/database');
    const credResult = await db.query(
      'SELECT id FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      return res.status(404).json({
        error: 'CREDENTIAL_NOT_FOUND',
        message: 'Credential not found',
      });
    }

    // Reset rate limit
    await rateLimitMonitor.resetRateLimit(credentialId);
    const rateLimitInfo = await rateLimitMonitor.getRateLimitInfo(credentialId);

    res.json({
      success: true,
      rateLimitInfo: rateLimitInfo ? {
        ...rateLimitInfo,
        warning: rateLimitInfo.percentageUsed >= rateLimitInfo.warningThreshold,
        resetInSeconds: Math.ceil((rateLimitInfo.reset - new Date()) / 1000),
      } : null,
    });

    logger.info(`Reset rate limit for credential ${credentialId}`);
  } catch (error) {
    logger.error('Error resetting rate limit:', error);
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to reset rate limit',
    });
  }
});

module.exports = router;
