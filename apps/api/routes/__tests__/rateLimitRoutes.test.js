/**
 * Rate Limit API Routes Tests
 * Tests for rate limit endpoints
 */

const request = require('supertest');
const express = require('express');
const rateLimitRoutes = require('../rateLimitRoutes');

// Mock dependencies
jest.mock('../../services/rateLimitMonitorService');
jest.mock('../../config/database');
jest.mock('../../middleware/auth', () => ({
  authenticateToken: (req, res, next) => {
    req.user = { id: 'user-123' };
    next();
  },
}));

const RateLimitMonitor = require('../../services/rateLimitMonitorService');
const db = require('../../config/database');

describe('Rate Limit Routes', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/api', rateLimitRoutes);
  });

  describe('GET /api/credentials/:credentialId/rate-limits', () => {
    it('should return rate limit info for credential', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 50,
        reset: new Date(Date.now() + 3600000),
        resetInSeconds: 3600,
        percentageUsed: 50,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .get(`/api/credentials/${credentialId}/rate-limits`)
        .expect(200);

      expect(response.body.rateLimitInfo).toBeDefined();
      expect(response.body.rateLimitInfo.credentialId).toBe(credentialId);
      expect(response.body.rateLimitInfo.warning).toBe(false);
    });

    it('should return warning flag when usage >= 80%', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 10,
        reset: new Date(Date.now() + 3600000),
        resetInSeconds: 3600,
        percentageUsed: 90,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .get(`/api/credentials/${credentialId}/rate-limits`)
        .expect(200);

      expect(response.body.rateLimitInfo.warning).toBe(true);
    });

    it('should return 404 if credential not found', async () => {
      const credentialId = 'cred-123';

      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .get(`/api/credentials/${credentialId}/rate-limits`)
        .expect(404);

      expect(response.body.error).toBe('CREDENTIAL_NOT_FOUND');
    });

    it('should return 404 if rate limit info not found', async () => {
      const credentialId = 'cred-123';

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(null);

      const response = await request(app)
        .get(`/api/credentials/${credentialId}/rate-limits`)
        .expect(404);

      expect(response.body.error).toBe('RATE_LIMIT_INFO_NOT_FOUND');
    });
  });

  describe('GET /api/rate-limits/summary', () => {
    it('should return rate limit summary for all credentials', async () => {
      const summary = [
        {
          credentialId: 'cred-1',
          platform: 'instagram',
          totalLimit: 100,
          remaining: 50,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 50,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
        {
          credentialId: 'cred-2',
          platform: 'facebook',
          totalLimit: 200,
          remaining: 100,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 50,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
      ];

      RateLimitMonitor.prototype.getRateLimitSummary.mockResolvedValue(summary);

      const response = await request(app)
        .get('/api/rate-limits/summary')
        .expect(200);

      expect(response.body.summary).toHaveLength(2);
      expect(response.body.stats.total).toBe(2);
      expect(response.body.stats.averageUsage).toBe(50);
    });

    it('should highlight credentials near limit', async () => {
      const summary = [
        {
          credentialId: 'cred-1',
          platform: 'instagram',
          totalLimit: 100,
          remaining: 10,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 90,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
        {
          credentialId: 'cred-2',
          platform: 'facebook',
          totalLimit: 200,
          remaining: 100,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 50,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
      ];

      RateLimitMonitor.prototype.getRateLimitSummary.mockResolvedValue(summary);

      const response = await request(app)
        .get('/api/rate-limits/summary')
        .expect(200);

      expect(response.body.stats.nearLimit).toBe(1);
      expect(response.body.stats.normal).toBe(1);
    });

    it('should sort by percentage used (highest first)', async () => {
      const summary = [
        {
          credentialId: 'cred-1',
          platform: 'instagram',
          totalLimit: 100,
          remaining: 50,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 50,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
        {
          credentialId: 'cred-2',
          platform: 'facebook',
          totalLimit: 200,
          remaining: 50,
          reset: new Date(Date.now() + 3600000),
          percentageUsed: 75,
          lastUpdated: new Date(),
          warningThreshold: 80,
        },
      ];

      RateLimitMonitor.prototype.getRateLimitSummary.mockResolvedValue(summary);

      const response = await request(app)
        .get('/api/rate-limits/summary')
        .expect(200);

      expect(response.body.summary[0].percentageUsed).toBe(75);
      expect(response.body.summary[1].percentageUsed).toBe(50);
    });
  });

  describe('POST /api/rate-limits/:credentialId/check', () => {
    it('should check if credential has quota', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 50,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 50,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(true);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/check`)
        .expect(200);

      expect(response.body.hasQuota).toBe(true);
      expect(response.body.rateLimitInfo).toBeDefined();
    });

    it('should return false if quota exceeded', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 0,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 100,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.checkRateLimit.mockResolvedValue(false);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/check`)
        .expect(200);

      expect(response.body.hasQuota).toBe(false);
    });
  });

  describe('POST /api/rate-limits/:credentialId/track', () => {
    it('should track API call for credential', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 49,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 51,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ platform: 'instagram' }] });
      RateLimitMonitor.prototype.trackApiCall.mockResolvedValue(undefined);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/track`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.rateLimitInfo.remaining).toBe(49);
    });
  });

  describe('POST /api/rate-limits/:credentialId/update-from-headers', () => {
    it('should update rate limit from headers', async () => {
      const credentialId = 'cred-123';
      const headers = {
        'x-rate-limit-limit': '100',
        'x-rate-limit-remaining': '45',
        'x-rate-limit-reset': Math.floor(Date.now() / 1000) + 3600,
      };
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 45,
        reset: new Date(Date.now() + 3600000),
        percentageUsed: 55,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.updateRateLimitFromResponse.mockResolvedValue(undefined);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/update-from-headers`)
        .send({ headers })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.rateLimitInfo.remaining).toBe(45);
    });

    it('should return 400 if headers not provided', async () => {
      const credentialId = 'cred-123';

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/update-from-headers`)
        .send({})
        .expect(400);

      expect(response.body.error).toBe('INVALID_REQUEST');
    });
  });

  describe('POST /api/rate-limits/:credentialId/reset', () => {
    it('should reset rate limit quota', async () => {
      const credentialId = 'cred-123';
      const rateLimitInfo = {
        credentialId,
        platform: 'instagram',
        totalLimit: 100,
        remaining: 100,
        reset: new Date(Date.now() + 86400000),
        percentageUsed: 0,
        lastUpdated: new Date(),
        warningThreshold: 80,
      };

      db.query.mockResolvedValue({ rows: [{ id: credentialId }] });
      RateLimitMonitor.prototype.resetRateLimit.mockResolvedValue(undefined);
      RateLimitMonitor.prototype.getRateLimitInfo.mockResolvedValue(rateLimitInfo);

      const response = await request(app)
        .post(`/api/rate-limits/${credentialId}/reset`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.rateLimitInfo.remaining).toBe(100);
      expect(response.body.rateLimitInfo.percentageUsed).toBe(0);
    });
  });
});
