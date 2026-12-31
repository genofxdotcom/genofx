/**
 * GenOfX Audit Logging Service
 * 
 * Centralized, immutable audit trail for all security events:
 * - Authorization checks (scope violations, role denials)
 * - Security detector assessments and actions
 * - Rate limit violations
 * - API calls and changes
 * - Error conditions
 */

const { v4: uuidv4 } = require('uuid');
const { logger } = require('../utils/logger');

class AuditLogger {
  constructor(db, redisClient = null) {
    this.db = db;
    this.redis = redisClient;
    this.localBuffer = []; // Fallback buffer if DB unavailable
    this.MAX_BUFFER_SIZE = 1000;
  }

  /**
   * Log security event with immutable storage
   * @param {object} event - event details
   * @param {string} event.type - event type (scope_violation, detector_hit, rate_limit, api_call, auth_failure)
   * @param {string} event.severity - severity (info, warn, error, critical)
   * @param {string} event.userId - user ID
   * @param {string} event.workspaceId - workspace ID
   * @param {string} event.appId - app ID (optional)
   * @param {object} event.details - event-specific details
   */
  async log(event) {
    try {
      const auditLog = {
        id: uuidv4(),
        timestamp: new Date().toISOString(),
        ...event,
        _hash: '', // For immutability verification
      };

      // Generate hash for immutability check
      auditLog._hash = this._generateHash(auditLog);

      // Try to persist to DB
      if (this.db && this.db.auditLogs) {
        try {
          await this.db.auditLogs.create(auditLog);
          
          // Publish to Redis for real-time alerts if high severity
          if ((event.severity === 'error' || event.severity === 'critical') && this.redis) {
            await this._publishAlert(auditLog);
          }
        } catch (dbError) {
          logger.warn('Audit log DB failed, buffering locally', { error: dbError.message });
          this._bufferLocally(auditLog);
        }
      } else {
        this._bufferLocally(auditLog);
      }

      return auditLog.id;
    } catch (error) {
      logger.error('Audit log error', { error: error.message });
      return null;
    }
  }

  /**
   * Log authorization/scope violation
   */
  async logScopeViolation(userId, workspaceId, requiredScopes, grantedScopes, endpoint, details = {}) {
    return this.log({
      type: 'scope_violation',
      severity: 'warn',
      userId,
      workspaceId,
      details: {
        requiredScopes,
        grantedScopes,
        endpoint,
        ...details,
      },
    });
  }

  /**
   * Log detector assessment result
   */
  async logDetectorAssessment(userId, workspaceId, appId, score, action, reasons, details = {}) {
    return this.log({
      type: 'detector_assessment',
      severity: action === 'block' ? 'error' : action === 'queue_for_review' ? 'warn' : 'info',
      userId,
      workspaceId,
      appId,
      details: {
        score,
        action,
        reasons,
        ...details,
      },
    });
  }

  /**
   * Log rate limit violation
   */
  async logRateLimitViolation(userId, rateLimitType, limit, period, details = {}) {
    return this.log({
      type: 'rate_limit_violation',
      severity: 'warn',
      userId,
      details: {
        rateLimitType,
        limit,
        period,
        ...details,
      },
    });
  }

  /**
   * Log API call
   */
  async logAPICall(userId, workspaceId, appId, method, path, statusCode, duration, details = {}) {
    return this.log({
      type: 'api_call',
      severity: statusCode >= 400 ? 'warn' : 'info',
      userId,
      workspaceId,
      appId,
      details: {
        method,
        path,
        statusCode,
        duration,
        ...details,
      },
    });
  }

  /**
   * Log authentication failure
   */
  async logAuthFailure(userId, reason, endpoint, details = {}) {
    return this.log({
      type: 'auth_failure',
      severity: 'warn',
      userId: userId || 'unknown',
      details: {
        reason,
        endpoint,
        ...details,
      },
    });
  }

  /**
   * Query audit logs with filtering
   */
  async query(filters = {}, limit = 100) {
    try {
      if (!this.db || !this.db.auditLogs) {
        return this.localBuffer.slice(0, limit);
      }

      const query = {};
      if (filters.userId) query.userId = filters.userId;
      if (filters.workspaceId) query.workspaceId = filters.workspaceId;
      if (filters.type) query.type = filters.type;
      if (filters.severity) query.severity = filters.severity;
      if (filters.since) query.timestamp = { $gte: filters.since.toISOString() };

      const logs = await this.db.auditLogs
        .find(query)
        .sort({ timestamp: -1 })
        .limit(Math.min(limit, 1000));

      return logs || [];
    } catch (error) {
      logger.error('Audit log query error', { error: error.message });
      return [];
    }
  }

  /**
   * Get audit summary for period
   */
  async getSummary(workspaceId, days = 7) {
    try {
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const summary = await this.db.auditLogs.aggregate([
        {
          $match: {
            workspaceId,
            timestamp: { $gte: since.toISOString() },
          },
        },
        {
          $group: {
            _id: '$type',
            count: { $sum: 1 },
          },
        },
        {
          $sort: { count: -1 },
        },
      ]);

      const criticalCount = await this.db.auditLogs.countDocuments({
        workspaceId,
        severity: 'critical',
        timestamp: { $gte: since.toISOString() },
      });

      return {
        period: { days, since },
        byType: Object.fromEntries(summary.map(s => [s._id, s.count])),
        criticalEvents: criticalCount,
      };
    } catch (error) {
      logger.error('Summary error', { error: error.message });
      return { period: { days }, byType: {}, criticalEvents: 0 };
    }
  }

  /**
   * Verify audit log integrity (check hash)
   */
  async verifyIntegrity(logId) {
    try {
      const log = await this.db.auditLogs.findOne({ id: logId });
      if (!log) return { valid: false, reason: 'Log not found' };

      const storedHash = log._hash;
      delete log._hash;
      const calculatedHash = this._generateHash(log);
      log._hash = storedHash;

      return {
        valid: storedHash === calculatedHash,
        logId,
        timestamp: log.timestamp,
      };
    } catch (error) {
      logger.error('Integrity check error', { error: error.message });
      return { valid: false, reason: error.message };
    }
  }

  /**
   * Buffer locally if DB unavailable
   */
  _bufferLocally(event) {
    this.localBuffer.push(event);
    if (this.localBuffer.length > this.MAX_BUFFER_SIZE) {
      this.localBuffer.shift(); // FIFO
    }
  }

  /**
   * Generate hash for immutability
   */
  _generateHash(event) {
    const crypto = require('crypto');
    const eventStr = JSON.stringify(event);
    return crypto.createHash('sha256').update(eventStr).digest('hex');
  }

  /**
   * Publish alert to monitoring system
   */
  async _publishAlert(event) {
    try {
      if (!this.redis) return;

      const severity = event.severity || 'info';
      const channel = `audit:alert:${severity}`;
      await this.redis.publish(channel, JSON.stringify({
        id: event.id,
        type: event.type,
        userId: event.userId,
        timestamp: event.timestamp,
        message: `${event.type.toUpperCase()}: ${event.details?._message || 'See details'}`,
      }));
    } catch (error) {
      logger.warn('Alert publish failed', { error: error.message });
    }
  }
}

module.exports = AuditLogger;
