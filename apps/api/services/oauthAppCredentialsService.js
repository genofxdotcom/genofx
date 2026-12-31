/**
 * OAuth App Credentials Service
 * Manages platform and user OAuth credentials with encryption
 */

const { query } = require('../config/db');
const encryptionService = require('./encryptionService');

class OAuthAppCredentialsService {
  /**
   * Get platform OAuth credentials for a connector
   */
  async getPlatformCredentials(connectorId) {
    try {
      const result = await query(
        `SELECT id, connector_id, app_id, app_secret, redirect_uri, scopes, is_active
         FROM oauth_app_credentials
         WHERE connector_id = $1 AND is_active = true
         LIMIT 1`,
        [connectorId]
      );

      if (!result.rows || result.rows.length === 0) {
        return null;
      }

      const credential = result.rows[0];
      return {
        ...credential,
        app_secret: encryptionService.decrypt(credential.app_secret)
      };
    } catch (error) {
      console.error(`Error getting platform credentials for ${connectorId}:`, error);
      throw error;
    }
  }

  /**
   * Get user OAuth credentials for a connector
   */
  async getUserCredentials(userId, connectorId) {
    try {
      const result = await query(
        `SELECT id, user_id, connector_id, app_id, app_secret
         FROM user_oauth_credentials
         WHERE user_id = $1 AND connector_id = $2
         LIMIT 1`,
        [userId, connectorId]
      );

      if (!result.rows || result.rows.length === 0) {
        return null;
      }

      const credential = result.rows[0];
      return {
        ...credential,
        app_secret: encryptionService.decrypt(credential.app_secret)
      };
    } catch (error) {
      console.error(`Error getting user credentials for ${userId}/${connectorId}:`, error);
      throw error;
    }
  }

  /**
   * Get credentials with fallback (user -> platform)
   */
  async getCredentialsWithFallback(userId, connectorId) {
    try {
      // Try user credentials first
      const userCreds = await this.getUserCredentials(userId, connectorId);
      if (userCreds) {
        return { ...userCreds, source: 'user' };
      }

      // Fall back to platform credentials
      const platformCreds = await this.getPlatformCredentials(connectorId);
      if (platformCreds) {
        return { ...platformCreds, source: 'platform' };
      }

      return null;
    } catch (error) {
      console.error(`Error getting credentials with fallback for ${userId}/${connectorId}:`, error);
      throw error;
    }
  }

  /**
   * Store user OAuth credentials
   */
  async storeUserCredentials(userId, connectorId, appId, appSecret) {
    try {
      const encryptedSecret = encryptionService.encrypt(appSecret);

      const result = await query(
        `INSERT INTO user_oauth_credentials (user_id, connector_id, app_id, app_secret)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, connector_id) DO UPDATE
         SET app_id = $3, app_secret = $4
         RETURNING id, user_id, connector_id, app_id, created_at`,
        [userId, connectorId, appId, encryptedSecret]
      );

      return result.rows[0];
    } catch (error) {
      console.error(`Error storing user credentials for ${userId}/${connectorId}:`, error);
      throw error;
    }
  }

  /**
   * Delete user OAuth credentials
   */
  async deleteUserCredentials(userId, connectorId) {
    try {
      const result = await query(
        `DELETE FROM user_oauth_credentials
         WHERE user_id = $1 AND connector_id = $2
         RETURNING id`,
        [userId, connectorId]
      );

      return result.rows.length > 0;
    } catch (error) {
      console.error(`Error deleting user credentials for ${userId}/${connectorId}:`, error);
      throw error;
    }
  }

  /**
   * List all platform credentials
   */
  async listPlatformCredentials() {
    try {
      const result = await query(
        `SELECT id, connector_id, app_id, redirect_uri, scopes, is_active, created_at
         FROM oauth_app_credentials
         ORDER BY connector_id ASC`
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error listing platform credentials:', error);
      throw error;
    }
  }

  /**
   * List user credentials
   */
  async listUserCredentials(userId) {
    try {
      const result = await query(
        `SELECT id, user_id, connector_id, app_id, created_at
         FROM user_oauth_credentials
         WHERE user_id = $1
         ORDER BY connector_id ASC`,
        [userId]
      );

      return result.rows || [];
    } catch (error) {
      console.error(`Error listing user credentials for ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Check if credentials exist for a connector
   */
  async hasCredentials(connectorId) {
    try {
      const result = await query(
        `SELECT 1 FROM oauth_app_credentials
         WHERE connector_id = $1 AND is_active = true
         LIMIT 1`,
        [connectorId]
      );

      return result.rows && result.rows.length > 0;
    } catch (error) {
      console.error(`Error checking credentials for ${connectorId}:`, error);
      throw error;
    }
  }
}

module.exports = new OAuthAppCredentialsService();
