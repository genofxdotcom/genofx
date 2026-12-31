const crypto = require('crypto');
const bcrypt = require('bcrypt');

const BCRYPT_ROUNDS = 12;
const TOKEN_PREFIX = 'gfx_live';
const TOKEN_TYPES = {
  KEY: 'key',
  CLI: 'cli',
  APP: 'app'
};
const RANDOM_LENGTH = 32; // 32 bytes = 64 hex chars

/**
 * Unified Token Service
 * Generates and parses tokens in format: gfx_live_{type}_{random}
 * Example: gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6
 */
class TokenService {
  /**
   * Generate a new token with unified format
   * @param {string} type - Token type: 'key', 'cli', or 'app'
   * @returns {string} Generated token in format gfx_live_{type}_{random}
   */
  static generateToken(type) {
    if (!Object.values(TOKEN_TYPES).includes(type)) {
      throw new Error(`Invalid token type: ${type}. Must be one of: ${Object.values(TOKEN_TYPES).join(', ')}`);
    }

    const randomBytes = crypto.randomBytes(RANDOM_LENGTH).toString('hex');
    return `${TOKEN_PREFIX}_${type}_${randomBytes}`;
  }

  /**
   * Parse a token to extract type and random components
   * @param {string} token - Token to parse
   * @returns {object} Object with { type, random, isValid }
   */
  static parseToken(token) {
    if (!token || typeof token !== 'string') {
      return { type: null, random: null, isValid: false };
    }

    const parts = token.split('_');
    
    // Expected format: gfx_live_{type}_{random}
    if (parts.length !== 4 || parts[0] !== 'gfx' || parts[1] !== 'live') {
      return { type: null, random: null, isValid: false };
    }

    const type = parts[2];
    const random = parts[3];

    if (!Object.values(TOKEN_TYPES).includes(type)) {
      return { type, random, isValid: false };
    }

    if (!random || random.length !== RANDOM_LENGTH * 2) {
      return { type, random, isValid: false };
    }

    return { type, random, isValid: true };
  }

  /**
   * Validate token format
   * @param {string} token - Token to validate
   * @returns {boolean} True if token has valid format
   */
  static isValidFormat(token) {
    const parsed = this.parseToken(token);
    return parsed.isValid;
  }

  /**
   * Hash a token using bcrypt
   * @param {string} token - Token to hash
   * @returns {Promise<string>} Hashed token
   */
  static async hashToken(token) {
    return bcrypt.hash(token, BCRYPT_ROUNDS);
  }

  /**
   * Compare a plain token with a hashed token
   * @param {string} plainToken - Plain token
   * @param {string} hashedToken - Hashed token
   * @returns {Promise<boolean>} True if tokens match
   */
  static async compareToken(plainToken, hashedToken) {
    return bcrypt.compare(plainToken, hashedToken);
  }

  /**
   * Generate a token preview (first 8 + last 8 chars)
   * @param {string} token - Token to preview
   * @returns {string} Token preview
   */
  static generatePreview(token) {
    if (!token || token.length <= 16) {
      return token;
    }
    return `${token.substring(0, 8)}...${token.substring(token.length - 8)}`;
  }

  /**
   * Extract token type from token
   * @param {string} token - Token to extract type from
   * @returns {string|null} Token type or null if invalid
   */
  static getTokenType(token) {
    const parsed = this.parseToken(token);
    return parsed.isValid ? parsed.type : null;
  }

  /**
   * Get all valid token types
   * @returns {object} Token types object
   */
  static getTokenTypes() {
    return { ...TOKEN_TYPES };
  }
}

module.exports = TokenService;
