/**
 * GenOfX Unified Security Detector Service
 * 
 * Composes multiple detection layers:
 * - OWASP Pattern Detection (rule-based)
 * - ML Anomaly Detection (statistical/behavioral)
 * - Heuristic Rules (account age, bounce history, warnings)
 * - Rate-limit & quota violations
 * 
 * Returns composite security score + action recommendations
 */

const owaspPatternDetector = require('./owaspPatternDetector');
const mlAnomalyDetector = require('./mlAnomalyDetector');
const { logger } = require('../utils/logger');

class SecurityDetector {
  constructor(db, redisClient, cache) {
    this.db = db;
    this.redis = redisClient;
    this.cache = cache;
    
    // Security thresholds
    this.BLOCK_THRESHOLD = 80;        // Block if score >= 80
    this.QUEUE_THRESHOLD = 60;        // Queue/review if score >= 60
    this.WARN_THRESHOLD = 40;         // Warn/log if score >= 40
    
    // Weights for score calculation (sum = 100)
    this.weights = {
      owaspPattern: 0.25,      // 25%
      mlAnomaly: 0.40,         // 40%
      heuristics: 0.20,        // 20%
      rateLimitViolation: 0.15 // 15%
    };
  }

  /**
   * Main assessment method
   * @param {object} payload - content to assess (title, message, userId, etc.)
   * @param {object} context - execution context (scopes, role, workspace, user, appId)
   * @returns {object} { blocked, score, reasons, action, details }
   */
  async assess(payload, context = {}) {
    try {
      const startTime = Date.now();
      const assessment = {
        blocked: false,
        score: 0,
        reasons: [],
        action: 'allow',
        details: {
          components: {},
          timestamp: new Date().toISOString(),
          userId: context.userId,
          workspaceId: context.workspaceId,
          appId: context.appId,
        },
      };

      // Layer 1: OWASP Pattern Detection
      const owaspScore = await this._assessOWASPPatterns(payload);
      if (owaspScore.detected) {
        assessment.components.owaspPatterns = owaspScore;
        assessment.score += owaspScore.score * this.weights.owaspPattern;
        assessment.reasons.push(...owaspScore.reasons);
      }

      // Layer 2: ML Anomaly Detection
      const mlScore = await this._assessMLAnomalies(payload, context);
      if (mlScore.anomaliesDetected) {
        assessment.components.mlAnomalies = mlScore;
        assessment.score += mlScore.score * this.weights.mlAnomaly;
        assessment.reasons.push(...mlScore.reasons);
      }

      // Layer 3: Heuristic Rules
      const heuristicScore = await this._assessHeuristics(payload, context);
      if (heuristicScore.triggered) {
        assessment.components.heuristics = heuristicScore;
        assessment.score += heuristicScore.score * this.weights.heuristics;
        assessment.reasons.push(...heuristicScore.reasons);
      }

      // Layer 4: Rate Limit Violations
      const rateLimitScore = await this._assessRateLimit(context);
      if (rateLimitScore.violated) {
        assessment.components.rateLimitViolation = rateLimitScore;
        assessment.score += rateLimitScore.score * this.weights.rateLimitViolation;
        assessment.reasons.push(...rateLimitScore.reasons);
      }

      // Normalize score to 0-100
      assessment.score = Math.min(100, Math.round(assessment.score));

      // Determine action
      if (assessment.score >= this.BLOCK_THRESHOLD) {
        assessment.blocked = true;
        assessment.action = 'block';
      } else if (assessment.score >= this.QUEUE_THRESHOLD) {
        assessment.action = 'queue_for_review';
      } else if (assessment.score >= this.WARN_THRESHOLD) {
        assessment.action = 'warn_and_log';
      }

      // Log assessment
      assessment.details.assessmentTime = Date.now() - startTime;
      await this._logAssessment(assessment, context);

      return assessment;
    } catch (error) {
      logger.error('Security detector error', { error: error.message, payload, context });
      // Fail-open: if detector fails, allow but warn
      return {
        blocked: false,
        score: 0,
        reasons: ['Detector error (allowed for availability)'],
        action: 'warn_and_log',
        error: error.message,
      };
    }
  }

  /**
   * Layer 1: OWASP Pattern Detection
   */
  async _assessOWASPPatterns(payload) {
    const { title = '', message = '', metadata = {} } = payload;
    const content = `${title} ${message} ${JSON.stringify(metadata)}`;

    const result = {
      detected: false,
      score: 0,
      reasons: [],
      patterns: [],
    };

    if (!content) return result;

    // Test content against OWASP patterns
    const patterns = [
      { regex: /<script|javascript:|on\w+\s*=/gi, rule: 'XSS_INJECTION', severity: 'critical', score: 40 },
      { regex: /union\s+select|drop\s+table|delete\s+from/gi, rule: 'SQL_INJECTION', severity: 'critical', score: 40 },
      { regex: /\$where:|eval\(/gi, rule: 'CODE_INJECTION', severity: 'critical', score: 40 },
      { regex: /base64_decode|exec\(|system\(/gi, rule: 'COMMAND_INJECTION', severity: 'high', score: 30 },
      { regex: /<!DOCTYPE|<html|<body/gi, rule: 'HTML_EMBEDDING', severity: 'high', score: 25 },
      { regex: /\$\{.*\}|%[a-zA-Z]/gi, rule: 'TEMPLATE_INJECTION', severity: 'high', score: 25 },
    ];

    for (const pattern of patterns) {
      if (pattern.regex.test(content)) {
        result.detected = true;
        result.score = Math.max(result.score, pattern.score);
        result.patterns.push({ rule: pattern.rule, severity: pattern.severity });
        result.reasons.push(`OWASP: ${pattern.rule} detected (${pattern.severity})`);
      }
    }

    return result;
  }

  /**
   * Layer 2: ML Anomaly Detection
   */
  async _assessMLAnomalies(payload, context) {
    const { userId, workspaceId, appId } = context;

    const result = {
      anomaliesDetected: false,
      score: 0,
      reasons: [],
      signals: [],
    };

    if (!userId || !workspaceId) return result;

    try {
      // Fetch user notification history
      const recentCalls = await this.db.notificationLogs.find({
        userId,
        workspaceId,
        createdAt: { $gte: new Date(Date.now() - 3600000) }, // Last 1 hour
      }).sort({ createdAt: -1 }).limit(100);

      if (!recentCalls || recentCalls.length === 0) return result;

      // Extract time intervals (rate)
      const intervals = [];
      for (let i = 1; i < recentCalls.length; i++) {
        const timeDiff = (recentCalls[i - 1].createdAt - recentCalls[i].createdAt) / 1000;
        intervals.push(timeDiff);
      }

      if (intervals.length < 3) return result;

      // Z-score detection on intervals
      const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const stdDev = Math.sqrt(
        intervals.reduce((sq, n) => sq + Math.pow(n - mean, 2), 0) / intervals.length
      );

      // Detect velocity spike (very short intervals)
      const velocitySpike = intervals.some(i => i < mean - 2 * stdDev);
      if (velocitySpike) {
        result.anomaliesDetected = true;
        result.score = Math.max(result.score, 25);
        result.signals.push('velocity_spike');
        result.reasons.push('ML: Abnormal sending velocity detected (spike)');
      }

      // Detect time-of-day anomaly
      const hour = new Date().getHours();
      const isOffHours = hour < 6 || hour > 22;
      if (isOffHours && recentCalls.length > 10) {
        result.anomaliesDetected = true;
        result.score = Math.max(result.score, 10);
        result.signals.push('off_hours_activity');
        result.reasons.push('ML: Activity during unusual hours');
      }

      // Detect volume spike
      if (recentCalls.length > 50) {
        result.anomaliesDetected = true;
        result.score = Math.max(result.score, 20);
        result.signals.push('volume_spike');
        result.reasons.push(`ML: High volume detected (${recentCalls.length} in 1 hour)`);
      }
    } catch (error) {
      logger.warn('ML anomaly detection error', { error: error.message, userId });
    }

    return result;
  }

  /**
   * Layer 3: Heuristic Rules
   */
  async _assessHeuristics(payload, context) {
    const { userId, workspaceId, role } = context;

    const result = {
      triggered: false,
      score: 0,
      reasons: [],
      flags: [],
    };

    if (!userId) return result;

    try {
      // Check account age
      const user = await this.db.users.findById(userId);
      if (user) {
        const accountAgeDays = (Date.now() - user.createdAt) / (1000 * 60 * 60 * 24);
        if (accountAgeDays < 1) {
          result.triggered = true;
          result.score += 15;
          result.flags.push('new_account');
          result.reasons.push('Heuristic: New account (<1 day old)');
        } else if (accountAgeDays < 7) {
          result.triggered = true;
          result.score += 8;
          result.flags.push('very_new_account');
          result.reasons.push('Heuristic: Very new account (<7 days old)');
        }

        // Check for past warnings/blocks
        const warnings = await this.db.securityWarnings.findOne({
          userId,
          workspaceId,
          type: { $in: ['block', 'review'] },
          createdAt: { $gte: new Date(Date.now() - 604800000) }, // Last 7 days
        });

        if (warnings) {
          result.triggered = true;
          result.score += 10;
          result.flags.push('prior_warning');
          result.reasons.push('Heuristic: Prior security warning in last 7 days');
        }
      }

      // Check for email bounces
      const bounces = await this.db.emailBounces.findOne({
        workspaceId,
        bounceCount: { $gte: 3 },
      });

      if (bounces) {
        result.triggered = true;
        result.score += 5;
        result.flags.push('bounce_history');
        result.reasons.push('Heuristic: Multiple email bounces');
      }

      // Role-based heuristics
      if (role === 'guest' || role === 'viewer') {
        result.triggered = true;
        result.score += 5;
        result.flags.push('restricted_role');
        result.reasons.push('Heuristic: Restricted role attempting send');
      }
    } catch (error) {
      logger.warn('Heuristic assessment error', { error: error.message, userId });
    }

    return result;
  }

  /**
   * Layer 4: Rate Limit Violations
   */
  async _assessRateLimit(context) {
    const { userId } = context;

    const result = {
      violated: false,
      score: 0,
      reasons: [],
    };

    if (!userId || !this.redis) return result;

    try {
      // Check if user has recent rate-limit violations
      const limitKey = `ratelimit:violation:${userId}`;
      const violations = await this.redis.get(limitKey);

      if (violations && parseInt(violations) > 0) {
        result.violated = true;
        result.score = Math.min(30, parseInt(violations) * 5); // 5 points per violation
        result.reasons.push(`Rate limit violations: ${violations}`);
      }
    } catch (error) {
      logger.warn('Rate limit check error', { error: error.message, userId });
    }

    return result;
  }

  /**
   * Log assessment for audit & monitoring
   */
  async _logAssessment(assessment, context) {
    try {
      const auditLog = {
        id: require('uuid').v4(),
        type: 'security_assessment',
        score: assessment.score,
        action: assessment.action,
        reasons: assessment.reasons,
        workspaceId: context.workspaceId,
        userId: context.userId,
        appId: context.appId,
        details: assessment.details,
        createdAt: new Date(),
      };

      await this.db.auditLogs.create(auditLog);

      // Alert on high scores
      if (assessment.score >= this.QUEUE_THRESHOLD) {
        logger.warn('High security score detected', {
          score: assessment.score,
          userId: context.userId,
          reasons: assessment.reasons,
        });
      }

      if (assessment.blocked) {
        logger.error('Security detection: blocked', {
          score: assessment.score,
          userId: context.userId,
          reasons: assessment.reasons,
        });
      }
    } catch (error) {
      logger.error('Audit log error', { error: error.message });
    }
  }

  /**
   * Get detector stats for monitoring
   */
  async getStats(workspaceId, days = 7) {
    try {
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const total = await this.db.auditLogs.countDocuments({
        workspaceId,
        type: 'security_assessment',
        createdAt: { $gte: since },
      });

      const blocked = await this.db.auditLogs.countDocuments({
        workspaceId,
        type: 'security_assessment',
        action: 'block',
        createdAt: { $gte: since },
      });

      const queued = await this.db.auditLogs.countDocuments({
        workspaceId,
        type: 'security_assessment',
        action: 'queue_for_review',
        createdAt: { $gte: since },
      });

      const avgScore = await this.db.auditLogs.aggregate([
        { $match: { workspaceId, type: 'security_assessment', createdAt: { $gte: since } } },
        { $group: { _id: null, avg: { $avg: '$score' } } }
      ]);

      return {
        period: { days, since },
        total,
        blocked,
        queued,
        avgScore: avgScore[0]?.avg || 0,
        blockRate: total > 0 ? (blocked / total * 100).toFixed(2) : 0,
      };
    } catch (error) {
      logger.error('Stats error', { error: error.message });
      return null;
    }
  }
}

module.exports = SecurityDetector;
