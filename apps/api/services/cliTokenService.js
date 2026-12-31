const db = require('../config/db');
const TokenService = require('./tokenService');

const BCRYPT_ROUNDS = 12;

class CLITokenService {
  /**
   * Generate a new CLI token
   * Format: gfx_live_cli_{random}
   */
  static generateToken() {
    return TokenService.generateToken('cli');
  }

  /**
   * Hash a token using bcrypt
   */
  static async hashToken(token) {
    return TokenService.hashToken(token);
  }

  /**
   * Compare token with hash
   */
  static async compareToken(token, hash) {
    return TokenService.compareToken(token, hash);
  }

  /**
   * Create a new CLI token
   */
  static async createToken(workspaceId, userId, name, expiresAt = null) {
    try {
      const token = this.generateToken();
      const tokenHash = await this.hashToken(token);

      const result = await db.query(
        `INSERT INTO cli_tokens (workspace_id, name, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, created_at, expires_at`,
        [workspaceId, name, tokenHash, userId, expiresAt]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to create token');
      }

      return {
        token,
        ...result.rows[0],
      };
    } catch (error) {
      if (error.code === '23505') {
        throw new Error('Token name already exists in this workspace');
      }
      throw error;
    }
  }

  /**
   * List all tokens for a workspace
   */
  static async listTokens(workspaceId) {
    try {
      const result = await db.query(
        `SELECT id, name, created_at, expires_at, last_used_at, last_used_ip, revoked_at
         FROM cli_tokens
         WHERE workspace_id = $1 AND revoked_at IS NULL
         ORDER BY created_at DESC`,
        [workspaceId]
      );

      return result.rows.map((row) => ({
        ...row,
        token_hash: this.generatePreview(row.id),
      }));
    } catch (error) {
      throw error;
    }
  }

  /**
   * Get token by ID
   */
  static async getToken(tokenId, workspaceId) {
    try {
      const result = await db.query(
        `SELECT id, name, created_at, expires_at, last_used_at, last_used_ip, revoked_at
         FROM cli_tokens
         WHERE id = $1 AND workspace_id = $2`,
        [tokenId, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Token not found');
      }

      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  /**
   * Validate a token
   */
  static async validateToken(token) {
    try {
      // Validate token format: gfx_live_cli_{random}
      if (!TokenService.isValidFormat(token)) {
        throw new Error('Invalid token format');
      }

      const tokenType = TokenService.getTokenType(token);
      if (tokenType !== 'cli') {
        throw new Error('Invalid token type');
      }

      // Get all tokens and compare (since we can't query by token directly)
      const result = await db.query(
        `SELECT id, workspace_id, token_hash, expires_at, revoked_at
         FROM cli_tokens
         WHERE revoked_at IS NULL
         LIMIT 1000`
      );

      for (const row of result.rows) {
        const isValid = await this.compareToken(token, row.token_hash);
        if (isValid) {
          // Check expiration
          if (row.expires_at && new Date(row.expires_at) < new Date()) {
            throw new Error('Token expired');
          }

          return {
            tokenId: row.id,
            workspaceId: row.workspace_id,
          };
        }
      }

      throw new Error('Invalid token');
    } catch (error) {
      throw error;
    }
  }

  /**
   * Revoke a token
   */
  static async revokeToken(tokenId, workspaceId) {
    try {
      const result = await db.query(
        `UPDATE cli_tokens
         SET revoked_at = NOW()
         WHERE id = $1 AND workspace_id = $2
         RETURNING id, name`,
        [tokenId, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Token not found');
      }

      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  /**
   * Rename a token
   */
  static async renameToken(tokenId, workspaceId, newName) {
    try {
      const result = await db.query(
        `UPDATE cli_tokens
         SET name = $1
         WHERE id = $2 AND workspace_id = $3
         RETURNING id, name`,
        [newName, tokenId, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Token not found');
      }

      return result.rows[0];
    } catch (error) {
      if (error.code === '23505') {
        throw new Error('Token name already exists in this workspace');
      }
      throw error;
    }
  }

  /**
   * Log token usage
   */
  static async logTokenUsage(tokenId, workspaceId, ipAddress, success = true, errorMessage = null) {
    try {
      // Update last_used_at on token
      await db.query(
        `UPDATE cli_tokens
         SET last_used_at = NOW(), last_used_ip = $1
         WHERE id = $2`,
        [ipAddress, tokenId]
      );

      // Log usage
      await db.query(
        `INSERT INTO token_usage_logs (token_id, workspace_id, ip_address, success, error_message)
         VALUES ($1, $2, $3, $4, $5)`,
        [tokenId, workspaceId, ipAddress, success, errorMessage]
      );
    } catch (error) {
      console.error('Failed to log token usage:', error);
      // Don't throw - logging failure shouldn't break the request
    }
  }

  /**
   * Get token usage history
   */
  static async getTokenUsage(tokenId, workspaceId, limit = 100, offset = 0) {
    try {
      const result = await db.query(
        `SELECT used_at as timestamp, ip_address as ip, success, error_message
         FROM token_usage_logs
         WHERE token_id = $1 AND workspace_id = $2
         ORDER BY used_at DESC
         LIMIT $3 OFFSET $4`,
        [tokenId, workspaceId, limit, offset]
      );

      const countResult = await db.query(
        `SELECT COUNT(*) as total FROM token_usage_logs
         WHERE token_id = $1 AND workspace_id = $2`,
        [tokenId, workspaceId]
      );

      return {
        logs: result.rows,
        total: parseInt(countResult.rows[0].total),
      };
    } catch (error) {
      throw error;
    }
  }

  /**
   * Check rate limit
   */
  static async checkRateLimit(workspaceId, ipAddress) {
    try {
      const now = new Date();
      const oneMinuteAgo = new Date(now.getTime() - 60000);
      const oneHourAgo = new Date(now.getTime() - 3600000);

      // Check per-IP limit (100/min)
      const perIpResult = await db.query(
        `SELECT COUNT(*) as count FROM token_usage_logs
         WHERE ip_address = $1 AND used_at > $2`,
        [ipAddress, oneMinuteAgo]
      );

      if (parseInt(perIpResult.rows[0].count) >= 100) {
        throw new Error('Rate limit exceeded: 100 requests per minute per IP');
      }

      // Check per-workspace limit (1000/hour)
      const perWorkspaceResult = await db.query(
        `SELECT COUNT(*) as count FROM token_usage_logs
         WHERE workspace_id = $1 AND used_at > $2`,
        [workspaceId, oneHourAgo]
      );

      if (parseInt(perWorkspaceResult.rows[0].count) >= 1000) {
        throw new Error('Rate limit exceeded: 1000 requests per hour per workspace');
      }

      return true;
    } catch (error) {
      throw error;
    }
  }

  /**
   * Generate token preview (first 8 + last 8 chars)
   */
  static generatePreview(tokenId) {
    const str = tokenId.toString();
    if (str.length <= 16) {
      return str;
    }
    return `${str.substring(0, 8)}...${str.substring(str.length - 8)}`;
  }

  /**
   * Clean up expired tokens (optional maintenance task)
   */
  static async cleanupExpiredTokens() {
    try {
      const result = await db.query(
        `UPDATE cli_tokens
         SET revoked_at = NOW()
         WHERE expires_at < NOW() AND revoked_at IS NULL
         RETURNING id`
      );

      console.log(`Cleaned up ${result.rows.length} expired tokens`);
      return result.rows.length;
    } catch (error) {
      console.error('Failed to cleanup expired tokens:', error);
      throw error;
    }
  }
}

module.exports = CLITokenService;
