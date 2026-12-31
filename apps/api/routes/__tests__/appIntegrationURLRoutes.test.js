/**
 * Tests for App Integration URL Routes
 */

jest.mock('../../utils/logger', () => ({
  log: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn()
  },
  info: jest.fn(),
  error: jest.fn()
}));

jest.mock('../../services/appIntegrationURLManager');
jest.mock('../../middleware/auth', () => ({
  authenticateToken: (req, res, next) => next()
}));

const request = require('supertest');
const express = require('express');
const appIntegrationURLRoutes = require('../appIntegrationURLRoutes');
const AppIntegrationURLManager = require('../../services/appIntegrationURLManager');

const app = express();
app.use(express.json());
app.use('/api/apps', appIntegrationURLRoutes);

describe('App Integration URL Routes', () => {
  const testAppId = 'test-app-123';
  const mockHostingUrl = 'https://api.genofx.com/apps/test-app-123';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/apps/:appId/hosting-url', () => {
    test('should return app hosting URL', async () => {
      AppIntegrationURLManager.getAppHostingURLs.mockResolvedValue({
        hosting_url: mockHostingUrl,
        created_at: new Date(),
        updated_at: new Date()
      });

      const res = await request(app)
        .get(`/api/apps/${testAppId}/hosting-url`)
        .expect(200);

      expect(res.body.hostingUrl).toBe(mockHostingUrl);
      expect(res.body.appId).toBe(testAppId);
    });

    test('should return 500 on service error', async () => {
      AppIntegrationURLManager.getAppHostingURLs.mockRejectedValue(new Error('Database error'));

      await request(app)
        .get(`/api/apps/${testAppId}/hosting-url`)
        .expect(500);
    });
  });

  describe('GET /api/apps/:appId/oauth-redirect/:platform', () => {
    test('should return OAuth redirect URL for platform', async () => {
      const redirectUrl = 'https://api.genofx.com/apps/test-app-123/oauth/callback/github';
      AppIntegrationURLManager.getOAuthRedirectURL.mockResolvedValue(redirectUrl);
      AppIntegrationURLManager.getSupportedPlatforms.mockReturnValue(['github', 'gitlab', 'instagram', 'facebook', 'linkedin', 'tiktok', 'pinterest', 'threads']);

      const res = await request(app)
        .get(`/api/apps/${testAppId}/oauth-redirect/github`)
        .expect(200);

      expect(res.body.redirectUrl).toBe(redirectUrl);
      expect(res.body.platform).toBe('github');
    });

    test('should return 400 for unsupported platform', async () => {
      AppIntegrationURLManager.getSupportedPlatforms.mockReturnValue(['github', 'gitlab']);

      const res = await request(app)
        .get(`/api/apps/${testAppId}/oauth-redirect/invalid`)
        .expect(400);

      expect(res.body.error).toContain('Unsupported platform');
    });
  });

  describe('POST /api/apps/:appId/integration-urls/generate', () => {
    test('should generate and store integration URLs', async () => {
      AppIntegrationURLManager.storeAppHostingURLs.mockResolvedValue({
        hosting_url: mockHostingUrl,
        oauth_callback_urls: JSON.stringify({}),
        created_at: new Date()
      });
      AppIntegrationURLManager.generateWebhookURL.mockReturnValue('https://webhooks.genofx.com/apps/test-app-123/webhooks');

      const res = await request(app)
        .post(`/api/apps/${testAppId}/integration-urls/generate`)
        .send({ environment: 'development' })
        .expect(200);

      expect(res.body.appId).toBe(testAppId);
      expect(res.body.environment).toBe('development');
    });

    test('should return 400 for invalid environment', async () => {
      const res = await request(app)
        .post(`/api/apps/${testAppId}/integration-urls/generate`)
        .send({ environment: 'invalid' })
        .expect(400);

      expect(res.body.error).toContain('Invalid environment');
    });
  });

  describe('GET /api/apps/:appId/supported-platforms', () => {
    test('should return list of supported platforms', async () => {
      AppIntegrationURLManager.getSupportedPlatforms.mockReturnValue([
        'github', 'gitlab', 'instagram', 'facebook', 'linkedin', 'tiktok', 'pinterest', 'threads'
      ]);

      const res = await request(app)
        .get(`/api/apps/${testAppId}/supported-platforms`)
        .expect(200);

      expect(res.body.platforms.length).toBe(8);
      expect(res.body.count).toBe(8);
    });
  });
});
