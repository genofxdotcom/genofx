/**
 * Rate Limit Enforcement Middleware Tests
 * Tests for rate limit checking, fallback, and enforcement
 */

const {
  checkRateLimitMiddleware,
  trackApiCallMiddleware,
  rateLimitWarningMiddleware,
  rateLimitErrorHandler,
  attemptFallback,
  logRateLimitEvent,
} = require('../rateLimitEnforcement');

// Mock dependencies
jest.mock('../../services/rateLimitMonitorService');
jest.mock('../../services/credentialsService');
jest.mock('../../config/database');

const RateLimitMonitor = require('../../services/rateLimitMonitorService');
const db = require('../../config/database');

describe('Rate Limit Enforcement Middleware', () => {
  let req, res, next;

  beforeEach(() => {
    jest.clearAllMocks();

    req = {
      user: { id: 'user-123' },
      body: { credentialId: 'cred-123' },
      headers: {},
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
      headers: {},
      locals: {},
    };

    next = jest.fn();
  });

  describe('checkRateLimitMiddleware', () => {
    it('should allow request if quota available', async () => {
      const rateLimitInfo = {
        credentialId: 'cred-123',
        platform: 'instagram',
        totalLimit: 100,
        remaining: 50,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 50,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });

      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(true);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      await checkRateLimitMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.rateLimitInfo).toBeDefined();
      expect(req.rateLimitInfo.credentialId).toBe('cred-123');
    });

    it('should return 429 if rate limit exceeded and no fallback available', async () => {
      const resetTime = new Date(Date.now() + 3600000);

      db.query.mockResolvedValue({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });

      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(false);
      RateLimitMonitor.prototype.getResetTime.mockResolvedValue(resetTime);

      // Mock no fallback available
      db.query.mockResolvedValueOnce({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });
      db.query.mockResolvedValueOnce({ rows: [] }); // No fallback credentials

      await checkRateLimitMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'RATE_LIMIT_EXCEEDED',
        })
      );
    });

    it('should fallback to GenOfX credentials if available', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });

      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(false);

      // Mock fallback credentials available
      db.query.mockResolvedValueOnce({
        rows: [{ id: 'genofx-cred-123' }],
      });

      await checkRateLimitMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.rateLimitFallback).toBeDefined();
      expect(req.rateLimitFallback.fallbackCredentialId).toBe('genofx-cred-123');
    });

    it('should skip check if no credential specified', async () => {
      req.body = {};
      req.query = {};
      req.params = {};

      await checkRateLimitMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should return 404 if credential not found', async () => {
      db.query.mockResolvedValue({ rows: [] });

      await checkRateLimitMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'CREDENTIAL_NOT_FOUND',
        })
      );
    });

    it('should return 403 if credential does not belong to user', async () => {
      db.query.mockResolvedValue({
        rows: [{ id: 'cred-123', user_id: 'other-user', platform: 'instagram' }],
      });

      await checkRateLimitMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'FORBIDDEN',
        })
      );
    });
  });

  describe('trackApiCallMiddleware', () => {
    it('should track API call after response', async () => {
      db.query.mockResolvedValue({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });

      RateLimitMonitor.prototype.trackApiCall.mockResolvedValue(undefined);
      RateLimitMonitor.prototype.updateRateLimitFromResponse.mockResolvedValue(undefined);

      await trackApiCallMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    it('should skip tracking if no credential specified', async () => {
      req.body = {};
      req.query = {};
      req.params = {};

      await trackApiCallMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    it('should skip tracking if no user', async () => {
      req.user = null;

      await trackApiCallMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });

  describe('rateLimitWarningMiddleware', () => {
    it('should attach warning if usage >= 80%', async () => {
      const rateLimitInfo = {
        credentialId: 'cred-123',
        platform: 'instagram',
        totalLimit: 100,
        remaining: 10,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 90,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      await rateLimitWarningMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.locals.rateLimitWarning).toBeDefined();
      expect(res.locals.rateLimitWarning.percentageUsed).toBe(90);
    });

    it('should not attach warning if usage < 80%', async () => {
      const rateLimitInfo = {
        credentialId: 'cred-123',
        platform: 'instagram',
        totalLimit: 100,
        remaining: 50,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 50,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      await rateLimitWarningMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.locals.rateLimitWarning).toBeUndefined();
    });
  });

  describe('rateLimitErrorHandler', () => {
    it('should handle rate limit exceeded error', () => {
      const err = {
        code: 'RATE_LIMIT_EXCEEDED',
        credentialId: 'cred-123',
        platform: 'instagram',
        resetTime: new Date(Date.now() + 3600000),
      };

      rateLimitErrorHandler(err, req, res, next);

      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'RATE_LIMIT_EXCEEDED',
        })
      );
    });

    it('should pass through non-rate-limit errors', () => {
      const err = new Error('Some other error');

      rateLimitErrorHandler(err, req, res, next);

      expect(next).toHaveBeenCalledWith(err);
    });
  });

  describe('attemptFallback', () => {
    it('should return fallback credential if available', async () => {
      db.query.mockResolvedValue({
        rows: [{ id: 'genofx-cred-123' }],
      });

      const result = await attemptFallback('user-123', 'instagram');

      expect(result.success).toBe(true);
      expect(result.credentialId).toBe('genofx-cred-123');
    });

    it('should return failure if no fallback available', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const result = await attemptFallback('user-123', 'instagram');

      expect(result.success).toBe(false);
    });
  });

  describe('logRateLimitEvent', () => {
    it('should log rate limit event', async () => {
      db.query.mockResolvedValue({ rows: [] });

      await logRateLimitEvent('user-123', 'cred-123', 'RATE_LIMIT_CHECK', {
        hasQuota: true,
      });

      expect(db.query).toHaveBeenCalled();
    });
  });

  describe('Integration Tests', () => {
    it('should handle complete rate limit check and fallback flow', async () => {
      // First query: get credential
      db.query.mockResolvedValueOnce({
        rows: [{ id: 'cred-123', user_id: 'user-123', platform: 'instagram' }],
      });

      // Rate limit check fails
      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(false);
      RateLimitMonitor.prototype.getResetTime.mockResolvedValue(
        new Date(Date.now() + 3600000)
      );

      // Second query: check for fallback credentials
      db.query.mockResolvedValueOnce({
        rows: [{ id: 'genofx-cred-123' }],
      });

      await checkRateLimitMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.rateLimitFallback).toBeDefined();
    });
  });
});
