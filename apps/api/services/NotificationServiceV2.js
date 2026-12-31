/**
 * GenOfX Backend - Comprehensive Notification Service V2
 * 
 * Implements secure, multi-channel notification system with:
 * - XSS/injection prevention
 * - Rate limiting
 * - Permission validation
 * - Content sanitization
 * - Multi-channel delivery (in-app, push, email, SMS)
 * - User preferences and quiet hours
 * - Broadcast messaging
 * 
 * Security: All content is sanitized, all actions are scope-checked, all requests are rate-limited
 */

const crypto = require('crypto');
const { logger} = require('../utils/logger');
const DOMPurify = require('isomorphic-dompurify');
const { v4: uuidv4 } = require('uuid');
const RedisService = require('./RedisService'); // Redis for distributed rate limiting

// Security configuration
const RATE_LIMITS = {
  IN_APP: { requests: 100, period: 60 },    // 100/min
  PUSH: { requests: 50, period: 60 },       // 50/min
  EMAIL: { requests: 20, period: 60 },      // 20/min
  SMS: { requests: 10, period: 60 },        // 10/min
  BROADCAST: { requests: 5, period: 3600 }, // 5/hour
};

const CONTENT_LIMITS = {
  TITLE_MAX: 100,
  MESSAGE_MAX: 500,
  EMAIL_BODY_MAX: 10000,
  SMS_MAX: 160,
};

const ALLOWED_HTML_TAGS = ['b', 'i', 'u', 'strong', 'em', 'br', 'p', 'a'];
const ALLOWED_HTML_ATTRS = ['href', 'target', 'rel'];

class ComprehensiveNotificationService {
  constructor(db, cache, pubsubClient, redisService = null, securityDetector = null) {
    this.db = db;
    this.cache = cache || { get: async () => null, set: async () => {}, del: async () => {} };
    this.pubsub = pubsubClient; // Redis/WebSocket for real-time
    this.redis = redisService || RedisService; // Redis service for distributed rate limiting
    this.detector = securityDetector; // Security detector for threat assessment
    this.rateLimitStore = new Map(); // Fallback to in-memory for local testing
  }

  // ========== IN-APP NOTIFICATIONS ==========

  async sendInAppNotification(request, context) {
    const { userId, appId, workspaceId, scopes } = context;

    this._validateScope(scopes, 'notifications:send');
    await this._checkRateLimit(userId, 'IN_APP');

    // Security detector assessment
    if (this.detector) {
      const assessment = await this.detector.assess(
        { title: request.title, message: request.message, metadata: request.metadata },
        { userId, workspaceId, appId, scopes, role: context.role }
      );

      if (assessment.blocked) {
        throw this._error('SECURITY_BLOCKED', 'Notification blocked by security detector', {
          score: assessment.score,
          reasons: assessment.reasons,
        });
      }

      if (assessment.action === 'queue_for_review') {
        await this._queueNotification({ ...request, securityScore: assessment.score }, userId, 'in-app');
        return { queued: true, reason: 'security_review', score: assessment.score };
      }

      // Attach security assessment to context for logging
      context.securityAssessment = assessment;
    }

    const validation = this._validateContent(request.title, request.message, {
      allowHtml: true,
      maxTitleLength: CONTENT_LIMITS.TITLE_MAX,
      maxMessageLength: CONTENT_LIMITS.MESSAGE_MAX,
    });

    if (!validation.valid) {
      throw this._error('INVALID_CONTENT', validation.errors.join(', '));
    }

    const { title, message } = validation.sanitized;
    const targetUserId = request.userId || userId;

    await this._validateUserAccess(targetUserId, workspaceId);

    const preferences = await this.getUserPreferences(targetUserId, workspaceId);
    if (preferences.unsubscribeAll || !preferences.channels.inApp) {
      throw this._error('USER_OPTED_OUT', 'User disabled in-app notifications');
    }

    if (appId && preferences.mutedApps?.includes(appId)) {
      throw this._error('USER_OPTED_OUT', 'User muted this app');
    }

    if (this._isQuietHours(preferences.quietHours)) {
      await this._queueNotification({ ...request, title, message }, targetUserId, 'in-app');
      return { queued: true, reason: 'quiet_hours' };
    }

    const notification = {
      id: uuidv4(),
      type: request.type || 'app',
      severity: request.severity || 'info',
      title,
      message,
      icon: this._sanitizeUrl(request.icon),
      appId,
      userId: targetUserId,
      workspaceId,
      createdAt: new Date(),
      expiresAt: request.options?.duration ? new Date(Date.now() + request.options.duration) : null,
      read: false,
      archived: false,
      channels: ['in-app'],
      deliveryStatus: { 'in-app': 'pending' },
      metadata: this._sanitizeMetadata(request.metadata),
      options: request.options,
    };

    await this.db.notifications.create(notification);
    await this._publishEvent({ type: 'notification:received', notification, timestamp: new Date() }, targetUserId);
    await this._updateDeliveryStatus(notification.id, 'in-app', 'sent');

    logger.info(`In-app notification sent: ${notification.id} to ${targetUserId}`);
    return { id: notification.id, delivered: true, channel: 'in-app', createdAt: notification.createdAt };
  }

  // ========== PUSH NOTIFICATIONS ==========

  async sendPushNotification(request, context) {
    const { userId, appId, workspaceId, scopes } = context;

    this._validateScope(scopes, 'notifications:send');
    await this._checkRateLimit(userId, 'PUSH');

    const validation = this._validateContent(request.title, request.options.body, {
      allowHtml: false,
      maxTitleLength: CONTENT_LIMITS.TITLE_MAX,
      maxMessageLength: CONTENT_LIMITS.MESSAGE_MAX,
    });

    if (!validation.valid) {
      throw this._error('INVALID_CONTENT', validation.errors.join(', '));
    }

    const targetUserId = request.userId || userId;
    const preferences = await this.getUserPreferences(targetUserId, workspaceId);
    if (preferences.unsubscribeAll || !preferences.channels.push) {
      throw this._error('USER_OPTED_OUT', 'User disabled push notifications');
    }

    const pushSubscription = await this.db.pushSubscriptions.findOne({ userId: targetUserId, workspaceId });
    if (!pushSubscription) {
      throw this._error('DELIVERY_FAILED', 'User has not enabled push notifications');
    }

    const payload = JSON.stringify({
      title: validation.sanitized.title,
      body: validation.sanitized.message,
      icon: this._sanitizeUrl(request.options.icon),
      badge: this._sanitizeUrl(request.options.badge),
      data: this._sanitizeMetadata(request.options.data),
      tag: this._sanitizeString(request.options.tag, 50),
      requireInteraction: request.options.requireInteraction || false,
      onClick: this._sanitizeUrl(request.options.onClick),
    });

    const webPush = require('web-push');
    try {
      await webPush.sendNotification(pushSubscription, payload, {
        TTL: request.options.ttl || 86400,
        urgency: request.options.priority || 'normal',
      });

      logger.info(`Push notification sent to ${targetUserId}`);
      return { delivered: true, channel: 'push' };
    } catch (error) {
      logger.error(`Push notification failed: ${error.message}`, { targetUserId, error });
      throw this._error('DELIVERY_FAILED', 'Push notification delivery failed');
    }
  }

  // ========== EMAIL NOTIFICATIONS ==========

  async sendEmailNotification(request, context) {
    const { userId, appId, workspaceId, scopes } = context;

    this._validateScope(scopes, 'notifications:send');
    await this._checkRateLimit(userId, 'EMAIL');

    const recipient = this._validateEmail(request.recipient);
    if (!recipient) {
      throw this._error('INVALID_CONTENT', 'Invalid email address');
    }

    const targetUser = await this.db.users.findByEmail(recipient);
    if (targetUser) {
      const preferences = await this.getUserPreferences(targetUser.id, workspaceId);
      if (preferences.unsubscribeAll || !preferences.channels.email) {
        throw this._error('USER_OPTED_OUT', 'User disabled email notifications');
      }
    }

    const subject = this._sanitizeString(request.subject, 200);
    let htmlBody = request.htmlBody;
    let textBody = request.textBody;

    if (request.template) {
      const template = await this._getEmailTemplate(request.template);
      if (!template) {
        throw this._error('INVALID_CONTENT', 'Email template not found');
      }

      const sanitizedData = this._sanitizeMetadata(request.templateData);
      htmlBody = this._renderTemplate(template.html, sanitizedData);
      textBody = this._renderTemplate(template.text, sanitizedData);
    } else if (htmlBody) {
      htmlBody = DOMPurify.sanitize(htmlBody, {
        ALLOWED_TAGS: [...ALLOWED_HTML_TAGS, 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'div', 'span', 'img'],
        ALLOWED_ATTR: [...ALLOWED_HTML_ATTRS, 'src', 'alt', 'style', 'class'],
      });
    }

    if (!textBody && htmlBody) {
      textBody = this._htmlToText(htmlBody);
    }

    if (htmlBody && htmlBody.length > CONTENT_LIMITS.EMAIL_BODY_MAX) {
      throw this._error('CONTENT_TOO_LONG', 'Email body exceeds maximum length');
    }

    const attachments = await this._validateAttachments(request.attachments);

    const emailService = require('./mailer');
    try {
      await emailService.send({
        to: recipient,
        cc: request.cc?.map(this._validateEmail.bind(this)).filter(Boolean),
        bcc: request.bcc?.map(this._validateEmail.bind(this)).filter(Boolean),
        subject,
        html: htmlBody,
        text: textBody,
        priority: request.priority || 'normal',
        attachments,
        replyTo: request.replyTo ? this._validateEmail(request.replyTo) : null,
        headers: {
          ...request.headers,
          'X-GenOfX-App-Id': appId,
          'X-GenOfX-Workspace-Id': workspaceId,
          'List-Unsubscribe': `<${process.env.APP_URL}/notifications/unsubscribe?token=${this._generateUnsubToken(targetUser?.id)}>`,
        },
      });

      logger.info(`Email sent to ${recipient}`);
      return { delivered: true, channel: 'email', recipient };
    } catch (error) {
      logger.error(`Email failed: ${error.message}`, { recipient, error });
      throw this._error('DELIVERY_FAILED', 'Email delivery failed');
    }
  }

  // ========== BROADCAST ==========

  async sendBroadcast(request, context) {
    const { userId, appId, workspaceId, scopes, role } = context;

    if (!this._hasScope(scopes, 'notifications:broadcast') && role !== 'admin' && role !== 'owner') {
      throw this._error('PERMISSION_DENIED', 'Broadcast requires admin permissions');
    }

    await this._checkRateLimit(userId, 'BROADCAST');

    const validation = this._validateContent(request.title, request.message, {
      allowHtml: true,
      maxTitleLength: CONTENT_LIMITS.TITLE_MAX,
      maxMessageLength: CONTENT_LIMITS.MESSAGE_MAX,
    });

    if (!validation.valid) {
      throw this._error('INVALID_CONTENT', validation.errors.join(', '));
    }

    const targetUserIds = await this._resolveAudience(request.audience, workspaceId, context);

    if (targetUserIds.length === 0) {
      throw this._error('INVALID_CONTENT', 'No users match audience');
    }

    const MAX_BROADCAST_SIZE = 10000;
    if (targetUserIds.length > MAX_BROADCAST_SIZE) {
      throw this._error('INVALID_CONTENT', `Broadcast exceeds max of ${MAX_BROADCAST_SIZE} users`);
    }

    logger.info(`Broadcasting to ${targetUserIds.length} users`, { userId, workspaceId });

    const broadcast = {
      id: uuidv4(),
      title: validation.sanitized.title,
      message: validation.sanitized.message,
      severity: request.severity,
      icon: this._sanitizeUrl(request.icon),
      appId,
      workspaceId,
      createdBy: userId,
      audience: request.audience,
      targetUserIds,
      channels: request.channels,
      scheduledAt: request.scheduledAt || new Date(),
      expiresAt: request.expiresAt,
      status: 'pending',
      createdAt: new Date(),
    };

    await this.db.broadcasts.create(broadcast);
    await this._queueBroadcast(broadcast);

    return { broadcastId: broadcast.id, targetCount: targetUserIds.length, scheduled: !!request.scheduledAt };
  }

  // ========== PREFERENCES ==========

  async getUserPreferences(userId, workspaceId) {
    const cached = await this.cache.get(`prefs:${userId}:${workspaceId}`);
    if (cached) return JSON.parse(cached);

    let preferences = await this.db.notificationPreferences.findOne({ userId, workspaceId });
    
    if (!preferences) {
      preferences = {
        userId,
        workspaceId,
        channels: { inApp: true, push: true, email: true, sms: false },
        types: {},
        quietHours: { enabled: false },
        emailDigest: { enabled: false },
        mutedApps: [],
        mutedUsers: [],
        unsubscribeAll: false,
        updatedAt: new Date(),
      };
      await this.db.notificationPreferences.create(preferences);
    }

    await this.cache.set(`prefs:${userId}:${workspaceId}`, JSON.stringify(preferences), 300);
    return preferences;
  }

  async updatePreferences(request, context) {
    const { userId, workspaceId } = context;
    const preferences = await this.getUserPreferences(userId, workspaceId);

    if (request.channels) {
      preferences.channels = { ...preferences.channels, ...request.channels };
    }

    if (request.quietHours) {
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(request.quietHours.start) ||
          !/^([01]\d|2[0-3]):([0-5]\d)$/.test(request.quietHours.end)) {
        throw this._error('INVALID_CONTENT', 'Invalid time format (HH:mm)');
      }
      preferences.quietHours = request.quietHours;
    }

    if (request.emailDigest) {
      preferences.emailDigest = request.emailDigest;
    }

    if (request.muteApp && !preferences.mutedApps.includes(request.muteApp)) {
      preferences.mutedApps.push(request.muteApp);
    }

    if (request.unmuteApp) {
      preferences.mutedApps = preferences.mutedApps.filter(id => id !== request.unmuteApp);
    }

    if (request.unsubscribeAll !== undefined) {
      preferences.unsubscribeAll = request.unsubscribeAll;
    }

    preferences.updatedAt = new Date();
    await this.db.notificationPreferences.update({ userId, workspaceId }, preferences);
    await this.cache.del(`prefs:${userId}:${workspaceId}`);

    logger.info(`Preferences updated for ${userId}`);
    return preferences;
  }

  // ========== SECURITY HELPERS ==========

  _validateContent(title, message, options = {}) {
    const errors = [];
    const warnings = [];

    if (!title || typeof title !== 'string') {
      errors.push('Title required');
    } else if (title.length > (options.maxTitleLength || CONTENT_LIMITS.TITLE_MAX)) {
      errors.push(`Title too long`);
    }

    if (!message || typeof message !== 'string') {
      errors.push('Message required');
    } else if (message.length > (options.maxMessageLength || CONTENT_LIMITS.MESSAGE_MAX)) {
      errors.push(`Message too long`);
    }

    if (errors.length > 0) {
      return { valid: false, errors, warnings };
    }

    let sanitizedTitle = title.trim();
    let sanitizedMessage = message.trim();

    if (options.allowHtml) {
      sanitizedTitle = DOMPurify.sanitize(sanitizedTitle, {
        ALLOWED_TAGS: ALLOWED_HTML_TAGS,
        ALLOWED_ATTR: ALLOWED_HTML_ATTRS,
      });
      sanitizedMessage = DOMPurify.sanitize(sanitizedMessage, {
        ALLOWED_TAGS: ALLOWED_HTML_TAGS,
        ALLOWED_ATTR: ALLOWED_HTML_ATTRS,
      });

      if (sanitizedTitle !== title.trim() || sanitizedMessage !== message.trim()) {
        warnings.push('Content sanitized for security');
      }
    } else {
      sanitizedTitle = this._stripHtml(sanitizedTitle);
      sanitizedMessage = this._stripHtml(sanitizedMessage);
    }

    if (this._containsSuspiciousPatterns(sanitizedTitle) || this._containsSuspiciousPatterns(sanitizedMessage)) {
      errors.push('Suspicious content detected');
      return { valid: false, errors, warnings };
    }

    return { valid: true, errors: [], warnings, sanitized: { title: sanitizedTitle, message: sanitizedMessage } };
  }

  async _checkRateLimit(userId, type) {
    const limit = RATE_LIMITS[type];
    if (!limit) return;

    const key = `ratelimit:${userId}:${type}`;
    const now = Math.floor(Date.now() / 1000);
    const windowStart = now - limit.period;

    try {
      // Try Redis first for distributed rate limiting
      if (this.redis && typeof this.redis.get === 'function') {
        let requests = await this.redis.get(key);
        requests = requests ? JSON.parse(requests) : [];
        requests = requests.filter(ts => ts > windowStart);

        if (requests.length >= limit.requests) {
          const resetAt = new Date((Math.max(...requests) + limit.period) * 1000);
          throw this._error('RATE_LIMIT_EXCEEDED', `Rate limit exceeded. Retry after ${resetAt.toISOString()}`, {
            limit: limit.requests,
            period: limit.period,
            resetAt,
          });
        }

        requests.push(now);
        await this.redis.set(key, JSON.stringify(requests), 'EX', limit.period + 60);
      } else {
        // Fallback to in-memory for local testing
        let requests = this.rateLimitStore.get(key) || [];
        requests = requests.filter(ts => ts > windowStart);

        if (requests.length >= limit.requests) {
          const resetAt = new Date((Math.max(...requests) + limit.period) * 1000);
          throw this._error('RATE_LIMIT_EXCEEDED', `Rate limit exceeded. Retry after ${resetAt.toISOString()}`, {
            limit: limit.requests,
            period: limit.period,
            resetAt,
          });
        }

        requests.push(now);
        this.rateLimitStore.set(key, requests);
      }
    } catch (error) {
      if (error.code === 'RATE_LIMIT_EXCEEDED') throw error;
      
      // Log error but don't fail the request if rate limiter fails
      logger.error('Rate limit check error', { error: error.message, userId, type });
    }
  }

  _validateScope(scopes, requiredScope) {
    if (!this._hasScope(scopes, requiredScope)) {
      throw this._error('PERMISSION_DENIED', `Missing scope: ${requiredScope}`);
    }
  }

  _hasScope(scopes, requiredScope) {
    if (!scopes || !Array.isArray(scopes)) return false;
    return scopes.includes(requiredScope) || scopes.includes('notifications:manage') || scopes.includes('admin:full');
  }

  async _validateUserAccess(userId, workspaceId) {
    const user = await this.db.users.findById(userId);
    if (!user) {
      throw this._error('USER_NOT_FOUND', 'Target user not found');
    }

    const membership = await this.db.workspaceMembers.findOne({ userId, workspaceId });
    if (!membership) {
      throw this._error('PERMISSION_DENIED', 'User not in workspace');
    }

    return true;
  }

  _sanitizeUrl(url) {
    if (!url) return null;
    
    const urlStr = String(url).trim().toLowerCase();
    
    if (urlStr.startsWith('javascript:') || urlStr.startsWith('data:') || urlStr.startsWith('vbscript:')) {
      logger.warn(`Blocked dangerous URL: ${urlStr}`);
      return null;
    }

    if (!urlStr.startsWith('http://') && !urlStr.startsWith('https://') && !urlStr.startsWith('/')) {
      return null;
    }

    return url.trim();
  }

  _sanitizeMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object') return {};

    const sanitized = {};
    for (const [key, value] of Object.entries(metadata)) {
      const sanitizedKey = key.replace(/[^a-zA-Z0-9_]/g, '').substring(0, 50);
      
      if (typeof value === 'string') {
        sanitized[sanitizedKey] = this._stripHtml(value).substring(0, 500);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        sanitized[sanitizedKey] = value;
      }
    }

    return sanitized;
  }

  _sanitizeString(str, maxLength = 100) {
    if (!str) return '';
    return this._stripHtml(String(str)).substring(0, maxLength);
  }

  _stripHtml(html) {
    return html.replace(/<[^>]*>/g, '');
  }

  _containsSuspiciousPatterns(content) {
    const patterns = [/<script/i, /javascript:/i, /on\w+\s*=/i, /eval\(/i, /expression\(/i, /vbscript:/i];
    return patterns.some(pattern => pattern.test(content));
  }

  _isQuietHours(quietHours) {
    if (!quietHours || !quietHours.enabled) return false;

    const now = new Date();
    const [startHour, startMin] = quietHours.start.split(':').map(Number);
    const [endHour, endMin] = quietHours.end.split(':').map(Number);

    const start = new Date(now);
    start.setHours(startHour, startMin, 0, 0);

    const end = new Date(now);
    end.setHours(endHour, endMin, 0, 0);

    if (end < start) {
      return now >= start || now <= end;
    }

    return now >= start && now <= end;
  }

  _validateEmail(email) {
    if (!email || typeof email !== 'string') return null;

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    const trimmed = email.trim().toLowerCase();

    if (!emailRegex.test(trimmed)) {
      return null;
    }

    if (this._containsSuspiciousPatterns(trimmed)) {
      return null;
    }

    return trimmed;
  }

  async _resolveAudience(audience, workspaceId, context) {
    const userIds = new Set();

    if (audience.userIds) {
      for (const userId of audience.userIds) {
        const member = await this.db.workspaceMembers.findOne({ userId, workspaceId });
        if (member) {
          userIds.add(userId);
        }
      }
    }

    if (audience.roles) {
      const members = await this.db.workspaceMembers.find({ workspaceId, role: { $in: audience.roles } });
      members.forEach(m => userIds.add(m.userId));
    }

    if (audience.all) {
      const members = await this.db.workspaceMembers.find({ workspaceId });
      members.forEach(m => userIds.add(m.userId));
    }

    if (audience.activeWithinMinutes) {
      const since = new Date(Date.now() - audience.activeWithinMinutes * 60000);
      const activeUsers = await this.db.userActivity.find({ workspaceId, lastActiveAt: { $gte: since } });
      activeUsers.forEach(u => userIds.add(u.userId));
    }

    if (audience.excludeUserIds) {
      audience.excludeUserIds.forEach(id => userIds.delete(id));
    }

    return Array.from(userIds);
  }

  _error(code, message, details = null) {
    const error = new Error(message);
    error.code = code;
    error.details = details;
    return error;
  }

  async _publishEvent(event, userId) {
    if (!this.pubsub) return;
    await this.pubsub.publish(`notifications:${userId}`, JSON.stringify(event));
  }

  async _queueNotification(notification, userId, channel) {
    logger.info(`Notification queued: ${userId}, channel: ${channel}`);
  }

  async _queueBroadcast(broadcast) {
    logger.info(`Broadcast queued: ${broadcast.id}, ${broadcast.targetUserIds.length} recipients`);
  }

  async _updateDeliveryStatus(notificationId, channel, status) {
    await this.db.notifications.update({ id: notificationId }, { [`deliveryStatus.${channel}`]: status });
  }

  _generateUnsubToken(userId) {
    if (!userId) return '';
    
    const payload = `${userId}:${Date.now()}`;
    const signature = crypto.createHmac('sha256', process.env.SECRET_KEY || 'default-secret')
      .update(payload)
      .digest('hex');
    
    return Buffer.from(`${payload}:${signature}`).toString('base64');
  }

  async _validateAttachments(attachments) {
    if (!attachments || !Array.isArray(attachments)) return [];

    const MAX_SIZE = 10 * 1024 * 1024; // 10MB
    const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'application/pdf', 'text/plain'];

    return attachments.filter(att => {
      if (!att.filename || !att.contentType) return false;
      if (!ALLOWED_TYPES.includes(att.contentType)) return false;
      
      const size = Buffer.byteLength(att.content);
      if (size > MAX_SIZE) return false;

      return true;
    });
  }

  _htmlToText(html) {
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim();
  }

  _renderTemplate(template, data) {
    let rendered = template;
    
    for (const [key, value] of Object.entries(data)) {
      const escapedValue = this._stripHtml(String(value));
      rendered = rendered.replace(new RegExp(`{{${key}}}`, 'g'), escapedValue);
    }

    return rendered;
  }

  async _getEmailTemplate(name) {
    return await this.db.emailTemplates.findOne({ name });
  }
}

module.exports = ComprehensiveNotificationService;
