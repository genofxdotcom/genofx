const db = require('../config/db');
const config = require('../config/environment');
const TokenService = require('./tokenService');

class ApiKeyService {
  /**
   * Generate a new API key
   * Format: gfx_live_key_{random}
   */
  generateKey() {
    return TokenService.generateToken('key');
  }

  /**
   * Hash an API key using bcrypt
   */
  async hashKey(key) {
    return TokenService.hashToken(key);
  }

  /**
   * Compare a plain key with a hashed key
   */
  async compareKey(plainKey, hashedKey) {
    return TokenService.compareToken(plainKey, hashedKey);
  }

  /**
   * Create a new API key
   */
  async createKey(workspaceId, userId, name, expiresAt = null) {
    const key = this.generateKey();
    const hashedKey = await this.hashKey(key);
    const keyPreview = `${key.substring(0, 8)}...${key.substring(key.length - 8)}`;

    const result = await db.query(
      `INSERT INTO api_keys (workspace_id, user_id, name, key_hash, key_preview, expires_at, created_at, last_used_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NULL)
       RETURNING id, name, key_preview, created_at, expires_at, last_used_at`,
      [workspaceId, userId, name, hashedKey, keyPreview, expiresAt]
    );

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      key: key, // Only returned once
      keyPreview: result.rows[0].key_preview,
      createdAt: result.rows[0].created_at,
      expiresAt: result.rows[0].expires_at,
      lastUsedAt: result.rows[0].last_used_at
    };
  }

  /**
   * List all API keys for a workspace
   */
  async listKeys(workspaceId, limit = 50, offset = 0) {
    const result = await db.query(
      `SELECT id, name, key_preview, created_at, expires_at, last_used_at, is_revoked
       FROM api_keys
       WHERE workspace_id = $1 AND is_revoked = false
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [workspaceId, limit, offset]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      keyPreview: row.key_preview,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at,
      isRevoked: row.is_revoked
    }));
  }

  /**
   * Get a specific API key
   */
  async getKey(keyId, workspaceId) {
    const result = await db.query(
      `SELECT id, name, key_preview, created_at, expires_at, last_used_at, is_revoked
       FROM api_keys
       WHERE id = $1 AND workspace_id = $2`,
      [keyId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('API key not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      keyPreview: row.key_preview,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at,
      isRevoked: row.is_revoked
    };
  }

  /**
   * Validate an API key
   */
  async validateKey(plainKey, workspaceId) {
    // Validate key format: gfx_live_key_{random}
    if (!TokenService.isValidFormat(plainKey)) {
      throw new Error('Invalid API key format');
    }

    const tokenType = TokenService.getTokenType(plainKey);
    if (tokenType !== 'key') {
      throw new Error('Invalid API key type');
    }

    const result = await db.query(
      `SELECT id, key_hash, expires_at, is_revoked, workspace_id
       FROM api_keys
       WHERE workspace_id = $1 AND is_revoked = false`,
      [workspaceId]
    );

    for (const row of result.rows) {
      const isValid = await this.compareKey(plainKey, row.key_hash);
      if (isValid) {
        // Check expiration
        if (row.expires_at && new Date(row.expires_at) < new Date()) {
          throw new Error('API key has expired');
        }

        // Log usage
        await this.logKeyUsage(row.id, true);
        return { id: row.id, workspaceId: row.workspace_id };
      }
    }

    throw new Error('Invalid API key');
  }

  /**
   * Revoke an API key
   */
  async revokeKey(keyId, workspaceId) {
    const result = await db.query(
      `UPDATE api_keys
       SET is_revoked = true, revoked_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name, is_revoked`,
      [keyId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('API key not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      isRevoked: result.rows[0].is_revoked
    };
  }

  /**
   * Rename an API key
   */
  async renameKey(keyId, workspaceId, newName) {
    const result = await db.query(
      `UPDATE api_keys
       SET name = $1
       WHERE id = $2 AND workspace_id = $3
       RETURNING id, name, key_preview, created_at, expires_at, last_used_at`,
      [newName, keyId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('API key not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      keyPreview: row.key_preview,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      lastUsedAt: row.last_used_at
    };
  }

  /**
   * Log API key usage
   */
  async logKeyUsage(keyId, success = true, ipAddress = null, errorMessage = null) {
    await db.query(
      `INSERT INTO api_key_usage_logs (api_key_id, success, ip_address, error_message, created_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [keyId, success, ipAddress, errorMessage]
    );

    // Update last_used_at
    if (success) {
      await db.query(
        `UPDATE api_keys SET last_used_at = NOW() WHERE id = $1`,
        [keyId]
      );
    }
  }

  /**
   * Get API key usage history
   */
  async getKeyUsage(keyId, workspaceId, limit = 100, offset = 0) {
    const result = await db.query(
      `SELECT l.id, l.success, l.ip_address, l.error_message, l.created_at
       FROM api_key_usage_logs l
       JOIN api_keys k ON l.api_key_id = k.id
       WHERE l.api_key_id = $1 AND k.workspace_id = $2
       ORDER BY l.created_at DESC
       LIMIT $3 OFFSET $4`,
      [keyId, workspaceId, limit, offset]
    );

    return result.rows.map(row => ({
      id: row.id,
      success: row.success,
      ipAddress: row.ip_address,
      errorMessage: row.error_message,
      createdAt: row.created_at
    }));
  }

  /**
   * Check rate limit for API key
   */
  async checkRateLimit(keyId, workspaceId, ipAddress) {
    const oneMinuteAgo = new Date(Date.now() - 60000);
    const oneHourAgo = new Date(Date.now() - 3600000);

    // Check per-IP rate limit (100/min)
    const ipResult = await db.query(
      `SELECT COUNT(*) as count FROM api_key_usage_logs
       WHERE api_key_id = $1 AND ip_address = $2 AND created_at > $3`,
      [keyId, ipAddress, oneMinuteAgo]
    );

    if (parseInt(ipResult.rows[0].count) >= 100) {
      throw new Error('Rate limit exceeded: 100 requests per minute per IP');
    }

    // Check per-workspace rate limit (1000/hour)
    const workspaceResult = await db.query(
      `SELECT COUNT(*) as count FROM api_key_usage_logs l
       JOIN api_keys k ON l.api_key_id = k.id
       WHERE k.workspace_id = $1 AND l.created_at > $2`,
      [workspaceId, oneHourAgo]
    );

    if (parseInt(workspaceResult.rows[0].count) >= 1000) {
      throw new Error('Rate limit exceeded: 1000 requests per hour per workspace');
    }
  }

  /**
   * Clean up expired API keys
   */
  async cleanupExpiredKeys() {
    const result = await db.query(
      `UPDATE api_keys
       SET is_revoked = true, revoked_at = NOW()
       WHERE expires_at < NOW() AND is_revoked = false
       RETURNING id`
    );

    return result.rows.length;
  }
}

module.exports = new ApiKeyService();
