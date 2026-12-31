/**
 * GitHub OAuth Routes Tests
 * Tests for GitHub OAuth flow endpoints with CSRF protection and error handling
 */

const request = require('supertest');
const express = require('express');
const oauthGithubRoutes = require('../oauthGithubRoutes');
const OAuthGithubService = require('../../services/oauthGithubService');

jest.mock('../../services/oauthGithubService');
jest.mock('../../config/database', () => ({
  getDb: jest.fn().mockResolvedValue({}),
}));
jest.mock('../../config/redis', () => ({
  getRedisClient: jest.fn().mockResolvedValue({
    setex: jest.fn().mockResolvedValue('OK'),
    get: jest.fn().mockResolvedValue(null),
    del: jest.fn().mockResolvedValue(1),
  }),
}));
jest.mock('../../middleware/auth', () => ({
  authenticateToken: (req, res, next) => {
    req.user = { id: 'test-user-id' };
    next();
  },
}));

describe('GitHub OAuth Routes', () => {
  let app;
  let mockService;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use('/api/oauth/github', oauthGithubRoutes);
    
    mockService = {
      initiateGitHubOAuth: jest.fn(),
      handleGitHubCallback: jest.fn(),
      disconnectGitHub: jest.fn(),
      getGitHubStatus: jest.fn(),
    };
    
    OAuthGithubService.mockImplementation(() => mockService);
    jest.clearAllMocks();
  });

  describe('POST /api/oauth/github/connect', () => {
    it('should initiate GitHub OAuth flow successfully', async () => {
      const mockResponse = {
        authorizationUrl: 'https://github.com/login/oauth/authorize?client_id=test&state=test-state',
        state: 'test-state',
      };

      mockService.initiateGitHubOAuth.mockResolvedValue(mockResponse);

      const response = await request(app)
        .post('/api/oauth/github/connect')
        .expect(200);

      expect(response.body).toEqual(mockResponse);
      expect(mockService.initiateGitHubOAuth).toHaveBeenCalledWith('test-user-id');
    });

    it('should return 400 on OAuth initiation error', async () => {
      mockService.initiateGitHubOAuth.mockRejectedValue(
        new Error('Failed to generate authorization URL')
      );

      const response = await request(app)
        .post('/api/oauth/github/connect')
        .expect(400);

      expect(response.body.error).toBe('OAUTH_INITIATION_FAILED');
      expect(response.body.message).toContain('Failed to generate authorization URL');
    });
  });

  describe('POST /api/oauth/github/callback', () => {
    it('should handle GitHub OAuth callback successfully', async () => {
      const mockResponse = {
        success: true,
        message: 'GitHub connected successfully',
        user: {
          id: 'github-user-id',
          login: 'testuser',
          email: 'test@example.com',
        },
      };

      mockService.handleGitHubCallback.mockResolvedValue(mockResponse);

      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({
          code: 'auth-code-123',
          state: 'test-state',
        })
        .expect(200);

      expect(response.body).toEqual(mockResponse);
      expect(mockService.handleGitHubCallback).toHaveBeenCalledWith(
        'auth-code-123',
        'test-state',
        'test-user-id'
      );
    });

    it('should return 400 for missing code', async () => {
      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({ state: 'test-state' })
        .expect(400);

      expect(response.body.error).toBe('INVALID_REQUEST');
      expect(response.body.message).toContain('Code and state are required');
    });

    it('should return 400 for missing state', async () => {
      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({ code: 'auth-code-123' })
        .expect(400);

      expect(response.body.error).toBe('INVALID_REQUEST');
      expect(response.body.message).toContain('Code and state are required');
    });

    it('should return 403 for CSRF validation failure', async () => {
      mockService.handleGitHubCallback.mockRejectedValue(
        new Error('Invalid state token. CSRF validation failed.')
      );

      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({
          code: 'auth-code-123',
          state: 'invalid-state',
        })
        .expect(403);

      expect(response.body.error).toBe('CSRF_VALIDATION_FAILED');
    });

    it('should return 403 for state mismatch', async () => {
      mockService.handleGitHubCallback.mockRejectedValue(
        new Error('Invalid state token')
      );

      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({
          code: 'auth-code-123',
          state: 'mismatched-state',
        })
        .expect(403);

      expect(response.body.error).toBe('STATE_MISMATCH');
    });

    it('should return 400 for invalid code', async () => {
      mockService.handleGitHubCallback.mockRejectedValue(
        new Error('Invalid code from GitHub')
      );

      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({
          code: 'invalid-code',
          state: 'test-state',
        })
        .expect(400);

      expect(response.body.error).toBe('OAUTH_CALLBACK_FAILED');
    });

    it('should return 503 for network error', async () => {
      mockService.handleGitHubCallback.mockRejectedValue(
        new Error('Network timeout connecting to GitHub')
      );

      const response = await request(app)
        .post('/api/oauth/github/callback')
        .send({
          code: 'auth-code-123',
          state: 'test-state',
        })
        .expect(503);

      expect(response.body.error).toBe('NETWORK_ERROR');
    });
  });

  describe('POST /api/oauth/github/disconnect', () => {
    it('should disconnect GitHub OAuth successfully', async () => {
      const mockResponse = {
        success: true,
        message: 'GitHub disconnected successfully',
      };

      mockService.disconnectGitHub.mockResolvedValue(mockResponse);

      const response = await request(app)
        .post('/api/oauth/github/disconnect')
        .expect(200);

      expect(response.body).toEqual(mockResponse);
      expect(mockService.disconnectGitHub).toHaveBeenCalledWith('test-user-id');
    });

    it('should return 400 when no token found', async () => {
      mockService.disconnectGitHub.mockRejectedValue(
        new Error('No GitHub token found for this user')
      );

      const response = await request(app)
        .post('/api/oauth/github/disconnect')
        .expect(400);

      expect(response.body.error).toBe('DISCONNECT_FAILED');
      expect(response.body.message).toContain('No GitHub token found');
    });

    it('should return 400 on disconnect error', async () => {
      mockService.disconnectGitHub.mockRejectedValue(
        new Error('Failed to revoke token')
      );

      const response = await request(app)
        .post('/api/oauth/github/disconnect')
        .expect(400);

      expect(response.body.error).toBe('DISCONNECT_FAILED');
    });
  });

  describe('GET /api/oauth/github/status', () => {
    it('should return connected status', async () => {
      const mockResponse = {
        connected: true,
        expiresAt: '2026-04-09T12:00:00Z',
        user: {
          login: 'testuser',
          email: 'test@example.com',
        },
      };

      mockService.getGitHubStatus.mockResolvedValue(mockResponse);

      const response = await request(app)
        .get('/api/oauth/github/status')
        .expect(200);

      expect(response.body).toEqual(mockResponse);
      expect(mockService.getGitHubStatus).toHaveBeenCalledWith('test-user-id');
    });

    it('should return disconnected status', async () => {
      const mockResponse = {
        connected: false,
        expiresAt: null,
        user: null,
      };

      mockService.getGitHubStatus.mockResolvedValue(mockResponse);

      const response = await request(app)
        .get('/api/oauth/github/status')
        .expect(200);

      expect(response.body).toEqual(mockResponse);
    });

    it('should return 500 on status check error', async () => {
      mockService.getGitHubStatus.mockRejectedValue(
        new Error('Failed to check status')
      );

      const response = await request(app)
        .get('/api/oauth/github/status')
        .expect(500);

      expect(response.body.error).toBe('STATUS_CHECK_FAILED');
    });
  });
});
