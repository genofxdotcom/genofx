const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const encryptionService = require('./encryptionService');
const credentialValidatorService = require('./credentialValidatorService');
const RedisService = require('./RedisService');

/**
 * Credentials Service
 * Manages user-provided API credentials for social platforms with full CRUD operations
 */
class CredentialsService {
  constructor() {
    this.redis = RedisService;
    this.CACHE_TTL = 3600; // 1 hour
  }

  /**
   * Add new credentials for a social platform
   * @param {string} userId - User ID
   * @param {string} platform - Social platform (instagram, facebook, linkedin, tiktok, pinterest, threads)
   * @param {string} label - Credential label
   * @param {object} credentials - Credential object
   * @returns {Promise<object>} Created credential (masked)
   */
  async addCredentials(userId, platform, label, credentials) {
    // Validate input
    if (!userId || !platform || !label || !credentials) {
      throw new Error('Missing required fields: userId, platform, label, credentials');
    }

    if (typeof label !== 'string' || label.length === 0 || label.length > 100) {
      throw new Error('Label must be a non-empty string (max 100 characters)');
    }

    const validPlatforms = ['instagram', 'facebook', 'linkedin', 'tiktok', 'pinterest', 'threads'];
    if (!validPlatforms.includes(platform)) {
      throw new Error(`Platform must be one of: ${validPlatforms.join(', ')}`);
    }

    // Validate credentials using validator service
    const validationResult = await credentialValidatorService.validate(platform, credentials);
    if (!validationResult.valid) {
      const error = new Error(validationResult.message || 'Credentials validation failed');
      error.code = validationResult.error || 'INVALID_CREDENTIALS';
      error.field = validationResult.field;
      throw error;
    }

    // Encrypt credentials
    const encryptedData = await encryptionService.encrypt(JSON.stringify(credentials));

    // Store in database
    const credentialId = uuidv4();
    const credentialType = Object.keys(credentials)[0] || 'api_key';

    const result = await db.query(
      `INSERT INTO credentials (id, user_id, platform, label, encrypted_credentials, credential_type, is_default, is_valid, last_validated, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        credentialId,
        userId,
        platform,
        label,
        JSON.stringify(encryptedData),
        credentialType,
        false,
        true,
        new Date(),
        JSON.stringify({ accountName: label })
      ]
    );

    // Invalidate cache
    await this.invalidateUserCredentialsCache(userId);

    return this.maskCredential(result.rows[0]);
  }

  /**
   * Get specific credential by ID
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @returns {Promise<object>} Credential (masked)
   */
  async getCredentials(userId, credentialId) {
    const result = await db.query(
      'SELECT * FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (result.rows.length === 0) {
      throw new Error('Credential not found');
    }

    return this.maskCredential(result.rows[0]);
  }

  /**
   * List all credentials for a user
   * @param {string} userId - User ID
   * @param {string} platform - Optional platform filter
   * @returns {Promise<array>} Array of credentials (masked)
   */
  async listCredentials(userId, platform = null) {
    // Try to get from cache first
    const cacheKey = `credentials:${userId}:${platform || 'all'}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    let query = 'SELECT * FROM credentials WHERE user_id = $1';
    const params = [userId];

    if (platform) {
      query += ' AND platform = $2';
      params.push(platform);
    }

    query += ' ORDER BY created_at DESC';

    const result = await db.query(query, params);
    const credentials = result.rows.map(cred => this.maskCredential(cred));

    // Cache the result
    await this.redis.setex(cacheKey, this.CACHE_TTL, JSON.stringify(credentials));

    return credentials;
  }

  /**
   * Update credential label or default flag
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @param {object} updates - Updates object { label?, isDefault? }
   * @returns {Promise<object>} Updated credential (masked)
   */
  async updateCredentials(userId, credentialId, updates) {
    // Verify ownership
    const credResult = await db.query(
      'SELECT * FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      throw new Error('Credential not found');
    }

    const credential = credResult.rows[0];
    const updateFields = [];
    const updateParams = [credentialId, userId];
    let paramIndex = 3;

    // Update label if provided
    if (updates.label !== undefined) {
      if (typeof updates.label !== 'string' || updates.label.length === 0 || updates.label.length > 100) {
        throw new Error('Label must be a non-empty string (max 100 characters)');
      }
      updateFields.push(`label = $${paramIndex}`);
      updateParams.push(updates.label);
      paramIndex++;
    }

    // Handle isDefault flag
    if (updates.isDefault !== undefined) {
      if (typeof updates.isDefault !== 'boolean') {
        throw new Error('isDefault must be a boolean');
      }

      if (updates.isDefault) {
        // Ensure only one default per platform per user
        await db.query(
          'UPDATE credentials SET is_default = FALSE WHERE user_id = $1 AND platform = $2 AND id != $3',
          [userId, credential.platform, credentialId]
        );
      }
      updateFields.push(`is_default = $${paramIndex}`);
      updateParams.push(updates.isDefault);
      paramIndex++;
    }

    if (updateFields.length === 0) {
      throw new Error('No updates provided');
    }

    const updateQuery = `
      UPDATE credentials 
      SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND user_id = $2
      RETURNING *
    `;

    const result = await db.query(updateQuery, updateParams);

    // Invalidate cache
    await this.invalidateUserCredentialsCache(userId);

    return this.maskCredential(result.rows[0]);
  }

  /**
   * Delete credential
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @returns {Promise<void>}
   */
  async deleteCredentials(userId, credentialId) {
    // Verify ownership
    const credResult = await db.query(
      'SELECT * FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      throw new Error('Credential not found');
    }

    // Delete credential
    await db.query(
      'DELETE FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    // Invalidate cache
    await this.invalidateUserCredentialsCache(userId);
  }

  /**
   * Test credential validity
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @returns {Promise<object>} Validation result { valid, message }
   */
  async testCredentials(userId, credentialId) {
    // Retrieve credential
    const credResult = await db.query(
      'SELECT * FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      throw new Error('Credential not found');
    }

    const credential = credResult.rows[0];

    // Decrypt credentials
    let decryptedCredentials;
    try {
      const encryptedData = JSON.parse(credential.encrypted_credentials);
      const decrypted = await encryptionService.decrypt(encryptedData);
      decryptedCredentials = JSON.parse(decrypted);
    } catch (error) {
      throw new Error('Failed to decrypt credentials');
    }

    // Validate credentials
    const validationResult = await credentialValidatorService.validate(
      credential.platform,
      decryptedCredentials
    );

    // Update last_validated and is_valid
    await db.query(
      'UPDATE credentials SET last_validated = CURRENT_TIMESTAMP, is_valid = $1 WHERE id = $2',
      [validationResult.valid, credentialId]
    );

    // Securely wipe decrypted data
    await encryptionService.secureWipe(JSON.stringify(decryptedCredentials));

    // Invalidate cache
    await this.invalidateUserCredentialsCache(userId);

    return {
      valid: validationResult.valid,
      message: validationResult.message || (validationResult.valid ? 'Credentials are valid' : 'Credentials are invalid')
    };
  }

  /**
   * Set credential as default for platform
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @returns {Promise<object>} Updated credential (masked)
   */
  async setDefaultCredentials(userId, credentialId) {
    return this.updateCredentials(userId, credentialId, { isDefault: true });
  }

  /**
   * Get rate limit info for credential
   * @param {string} userId - User ID
   * @param {string} credentialId - Credential ID
   * @returns {Promise<object>} Rate limit info
   */
  async getRateLimitInfo(userId, credentialId) {
    // Verify ownership
    const credResult = await db.query(
      'SELECT * FROM credentials WHERE id = $1 AND user_id = $2',
      [credentialId, userId]
    );

    if (credResult.rows.length === 0) {
      throw new Error('Credential not found');
    }

    // Get rate limit info
    const rateLimitResult = await db.query(
      'SELECT * FROM rate_limit_tracking WHERE credential_id = $1',
      [credentialId]
    );

    if (rateLimitResult.rows.length === 0) {
      return {
        credentialId,
        totalLimit: null,
        remaining: null,
        reset: null,
        percentageUsed: null,
        lastUpdated: null,
        warningThreshold: 80
      };
    }

    const rateLimit = rateLimitResult.rows[0];
    const percentageUsed = rateLimit.total_limit > 0 
      ? Math.round(((rateLimit.total_limit - rateLimit.remaining) / rateLimit.total_limit) * 100)
      : 0;

    const resetInSeconds = Math.max(0, Math.floor((new Date(rateLimit.reset) - new Date()) / 1000));

    return {
      credentialId,
      platform: rateLimit.platform,
      totalLimit: rateLimit.total_limit,
      remaining: rateLimit.remaining,
      reset: rateLimit.reset,
      resetInSeconds,
      percentageUsed,
      lastUpdated: rateLimit.last_updated,
      warningThreshold: 80
    };
  }

  /**
   * Mask credential for display (hide encrypted values)
   * @param {object} credential - Credential object
   * @returns {object} Masked credential
   */
  maskCredential(credential) {
    if (!credential) return null;
    
    return {
      id: credential.id,
      platform: credential.platform,
      label: credential.label,
      credentialType: credential.credential_type,
      isDefault: credential.is_default,
      isValid: credential.is_valid,
      lastValidated: credential.last_validated,
      createdAt: credential.created_at,
      updatedAt: credential.updated_at,
      expiresAt: credential.expires_at,
      maskedCredential: '••••••••••••••••',
      metadata: credential.metadata
    };
  }

  /**
   * Invalidate user credentials cache
   * @param {string} userId - User ID
   * @returns {Promise<void>}
   */
  async invalidateUserCredentialsCache(userId) {
    const platforms = ['instagram', 'facebook', 'linkedin', 'tiktok', 'pinterest', 'threads'];
    
    // Invalidate all platform caches
    for (const platform of platforms) {
      await this.redis.del(`credentials:${userId}:${platform}`);
    }
    
    // Invalidate all credentials cache
    await this.redis.del(`credentials:${userId}:all`);
  }
}

module.exports = new CredentialsService();
