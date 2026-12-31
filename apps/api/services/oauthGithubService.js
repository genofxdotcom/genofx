/**
 * GitHub OAuth Service
 * Handles GitHub OAuth flow with CSRF protection, token encryption, and audit logging
 * Implements: Requirements 4.1-4.7, Design Component 2
 */

const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const GitHubOAuthClient = require('./githubOAuthClient');
const { encrypt, decrypt, secureWipe } = require('./encryptionService');
const { auditLogger } = require('./auditLogger');

class OAuthGithubService {
  constructor(db, redis) {
    this.db = db;
    this.redis = redis;
    this.githubClient = new GitHubOAuthClient({
      clientId: process.env.GITHUB_CLIENT_ID || 'Iv23liSM0y97Z0uvZcA3',
      clientSecret: process.env.GITHUB_CLIENT_SECRET || 'fcbbb3d749bc39422ea23268ccb36423acea0d80',
      redirectUri: process.env.GITHUB_REDIRECT_URI || 'http://localhost:3001/api/oauth/github/callback',
      scopes: ['repo', 'user:email', 'read:user'],
    });
    this.STATE_TOKEN_TTL = 5 * 60; // 5 minutes in seconds
  }

  /**
   * Initiate GitHub OAuth flow
   * Generates authorization URL and CSRF state token
   * 
   * @param {string} userId - User ID
   * @returns {Promise<Object>} - { authorizationUrl, state }
   */
  async initiateGitHubOAuth(userId) {
    if (!userId) {
      throw new Error('User ID is required');
    }

    try {
      // Generate authorization URL and state token
      const { authUrl, state } = this.githubClient.generateAuthorizationUrl({
        scopes: ['repo', 'user:email', 'read:user'],
      });

      // Store state token in Redis with TTL for CSRF protection
      const stateKey = `oauth:github:state:${state}`;
      await this.redis.setex(stateKey, this.STATE_TOKEN_TTL, userId);

      // Log OAuth initiation
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_INITIATED',
        details: { state },
      });

      return {
        authorizationUrl: authUrl,
        state,
      };
    } catch (error) {
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_INITIATION_FAILED',
        details: { error: error.message },
      });
      throw error;
    }
  }

  /**
   * Handle GitHub OAuth callback
   * Validates state token, exchanges code for token, encrypts and stores
   * 
   * @param {string} code - Authorization code from GitHub
   * @param {string} state - State token for CSRF validation
   * @param {string} userId - User ID
   * @returns {Promise<Object>} - { success, message, user }
   */
  async handleGitHubCallback(code, state, userId) {
    if (!code || !state || !userId) {
      throw new Error('Code, state, and user ID are required');
    }

    let decryptedToken = null;

    try {
      // Validate state token (CSRF protection)
      const stateKey = `oauth:github:state:${state}`;
      const storedUserId = await this.redis.get(stateKey);

      if (!storedUserId || storedUserId !== userId) {
        await this._logAuditEvent({
          userId,
          action: 'OAUTH_GITHUB_STATE_MISMATCH',
          details: { state, storedUserId },
        });
        throw new Error('Invalid state token. CSRF validation failed.');
      }

      // Delete state token (one-time use)
      await this.redis.del(stateKey);

      // Exchange authorization code for access token
      const tokenResponse = await this.githubClient.exchangeCodeForToken(code, state);
      decryptedToken = tokenResponse.accessToken;

      // Get user information
      const userInfo = await this.githubClient.getUser(decryptedToken);

      // Encrypt access token before storage
      const encryptedToken = await encrypt(decryptedToken);

      // Calculate expiration time (GitHub tokens don't expire by default, set 1 year)
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

      // Store encrypted token in database
      await this.db.query(
        `INSERT INTO oauth_tokens (user_id, provider, encrypted_access_token, expires_at, scope, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         ON CONFLICT (user_id, provider) DO UPDATE SET
           encrypted_access_token = $3,
           expires_at = $4,
           scope = $5,
           updated_at = NOW(),
           revoked_at = NULL`,
        [
          userId,
          'github',
          JSON.stringify(encryptedToken),
          expiresAt,
          JSON.stringify(tokenResponse.scope ? tokenResponse.scope.split(' ') : ['repo', 'user:email', 'read:user']),
        ]
      );

      // Log successful OAuth connection
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_CONNECTED',
        details: {
          githubUserId: userInfo.id,
          githubLogin: userInfo.login,
          email: userInfo.email,
        },
      });

      return {
        success: true,
        message: 'GitHub connected successfully',
        user: {
          id: userInfo.id,
          login: userInfo.login,
          email: userInfo.email,
        },
      };
    } catch (error) {
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_CALLBACK_FAILED',
        details: { error: error.message, code },
      });
      throw error;
    } finally {
      // Securely wipe decrypted token from memory
      if (decryptedToken) {
        await secureWipe(decryptedToken);
      }
    }
  }

  /**
   * Disconnect GitHub OAuth
   * Revokes token with GitHub API and deletes from database
   * 
   * @param {string} userId - User ID
   * @returns {Promise<Object>} - { success, message }
   */
  async disconnectGitHub(userId) {
    if (!userId) {
      throw new Error('User ID is required');
    }

    let decryptedToken = null;

    try {
      // Retrieve stored token
      const result = await this.db.query(
        'SELECT encrypted_access_token FROM oauth_tokens WHERE user_id = $1 AND provider = $2',
        [userId, 'github']
      );

      if (result.rows.length === 0) {
        throw new Error('No GitHub token found for this user');
      }

      const encryptedTokenData = result.rows[0].encrypted_access_token;
      decryptedToken = await decrypt(encryptedTokenData);

      // Revoke token with GitHub API
      try {
        await this.githubClient.revokeToken(decryptedToken);
      } catch (revokeError) {
        // Log revocation error but continue with deletion
        console.warn('Failed to revoke GitHub token:', revokeError.message);
      }

      // Delete token from database
      await this.db.query(
        'UPDATE oauth_tokens SET revoked_at = NOW() WHERE user_id = $1 AND provider = $2',
        [userId, 'github']
      );

      // Log disconnection
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_DISCONNECTED',
        details: {},
      });

      return {
        success: true,
        message: 'GitHub disconnected successfully',
      };
    } catch (error) {
      await this._logAuditEvent({
        userId,
        action: 'OAUTH_GITHUB_DISCONNECT_FAILED',
        details: { error: error.message },
      });
      throw error;
    } finally {
      // Securely wipe decrypted token from memory
      if (decryptedToken) {
        await secureWipe(decryptedToken);
      }
    }
  }

  /**
   * Get GitHub OAuth connection status
   * Checks if user has valid GitHub token
   * 
   * @param {string} userId - User ID
   * @returns {Promise<Object>} - { connected, expiresAt, user }
   */
  async getGitHubStatus(userId) {
    if (!userId) {
      throw new Error('User ID is required');
    }

    try {
      // Retrieve token from database
      const result = await this.db.query(
        'SELECT encrypted_access_token, expires_at, revoked_at FROM oauth_tokens WHERE user_id = $1 AND provider = $2',
        [userId, 'github']
      );

      if (result.rows.length === 0) {
        return {
          connected: false,
          expiresAt: null,
          user: null,
        };
      }

      const tokenRecord = result.rows[0];

      // Check if token is revoked
      if (tokenRecord.revoked_at) {
        return {
          connected: false,
          expiresAt: null,
          user: null,
        };
      }

      let decryptedToken = null;

      try {
        // Decrypt token
        decryptedToken = await decrypt(tokenRecord.encrypted_access_token);

        // Validate token with GitHub API
        const isValid = await this.githubClient.validateToken(decryptedToken);

        if (!isValid) {
          return {
            connected: false,
            expiresAt: null,
            user: null,
          };
        }

        // Get user information
        const userInfo = await this.githubClient.getUser(decryptedToken);

        return {
          connected: true,
          expiresAt: tokenRecord.expires_at,
          user: {
            login: userInfo.login,
            email: userInfo.email,
          },
        };
      } finally {
        // Securely wipe decrypted token from memory
        if (decryptedToken) {
          await secureWipe(decryptedToken);
        }
      }
    } catch (error) {
      console.error('Failed to get GitHub status:', error.message);
      return {
        connected: false,
        expiresAt: null,
        user: null,
      };
    }
  }

  /**
   * Log audit event
   * @private
   */
  async _logAuditEvent({ userId, action, details }) {
    try {
      if (auditLogger) {
        await auditLogger.log({
          type: action,
          severity: action.includes('FAILED') ? 'warn' : 'info',
          userId,
          details,
        });
      }
    } catch (error) {
      console.error('Failed to log audit event:', error.message);
    }
  }
}

module.exports = OAuthGithubService;
