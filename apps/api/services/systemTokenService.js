/**
 * System Token Service
 * 
 * Manages automatic token generation for built-in system apps.
 * System apps are granted full permissions and high rate limits.
 */

const crypto = require('crypto');
const { SYSTEM_APPS, getSystemAppIds } = require('../config/systemApps');

/**
 * Generate a system token for a built-in app
 * System tokens are deterministic and never expire
 */
function generateSystemToken(appId) {
  const systemApp = SYSTEM_APPS[appId];
  if (!systemApp) {
    throw new Error(`App ${appId} is not a system app`);
  }

  // Create deterministic token based on app ID and secret
  const secret = process.env.SYSTEM_TOKEN_SECRET || 'system-token-secret';
  const message = `${appId}:system:${secret}`;
  const token = crypto
    .createHash('sha256')
    .update(message)
    .digest('hex');

  return token;
}

/**
 * Verify a system token
 */
function verifySystemToken(appId, token) {
  try {
    const expectedToken = generateSystemToken(appId);
    return token === expectedToken;
  } catch (error) {
    return false;
  }
}

/**
 * Get system app context (permissions, rate limit, etc.)
 */
function getSystemAppContext(appId) {
  const systemApp = SYSTEM_APPS[appId];
  if (!systemApp) {
    return null;
  }

  return {
    id: appId,
    type: 'system',
    permissions: systemApp.permissions,
    rateLimit: systemApp.rateLimit,
    isSystem: true,
    expiresAt: null, // System tokens never expire
  };
}

/**
 * Initialize system tokens in database (called at startup)
 * This ensures system apps have tokens in the database
 */
async function initializeSystemTokens(db) {
  try {
    const systemAppIds = getSystemAppIds();

    for (const appId of systemAppIds) {
      const systemApp = SYSTEM_APPS[appId];
      const token = generateSystemToken(appId);
      const tokenHash = crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');

      // Check if token already exists
      const existing = await db.query(
        'SELECT id FROM app_tokens WHERE app_id = $1 AND is_active = true',
        [appId]
      );

      if (existing.rows.length === 0) {
        // Create system token
        await db.query(
          `INSERT INTO app_tokens 
           (app_id, token_hash, permissions, allowed_endpoints, rate_limit, created_at, is_active)
           VALUES ($1, $2, $3, $4, $5, NOW(), true)`,
          [
            appId,
            tokenHash,
            JSON.stringify(systemApp.permissions),
            JSON.stringify(['*']), // System apps can access all endpoints
            systemApp.rateLimit,
          ]
        );

        console.log(`✓ System token initialized for app: ${appId}`);
      }
    }

    console.log(`✓ All ${systemAppIds.length} system tokens initialized`);
  } catch (error) {
    console.error('Error initializing system tokens:', error);
    throw error;
  }
}

module.exports = {
  generateSystemToken,
  verifySystemToken,
  getSystemAppContext,
  initializeSystemTokens,
};
