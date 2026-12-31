/**
 * TierService - Cloud OS Subscription Tier Management
 * 
 * Manages user subscription tiers and enforces limits.
 * 
 * Tiers:
 * - Free: 4GB RAM, 2 vCPU, 2h/day, 5GB storage, ads, NO overusage
 * - Enterprise ($5/month): Same base + no ads + overusage unlocked
 * 
 * Key rules:
 * - Both plans get SAME base resources
 * - Enterprise = Free minus ads plus overusage unlocked
 * - Free users CANNOT pay for anything. Hard limits only.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// Tier configuration (LOCKED)
const TIER_CONFIG = {
  free: {
    name: 'Free',
    price: 0,
    ramMb: 4096,
    vcpu: 4,
    dailyHours: 2,
    storageGb: 5,
    hasAds: true,
    overusageEnabled: false,
    description: 'Free with ads, hard limits'
  },
  enterprise: {
    name: 'Enterprise',
    price: 5.00, // $5/month
    ramMb: 4096,
    vcpu: 4,
    dailyHours: 2, // Same base
    storageGb: 5, // Same base
    hasAds: false,
    overusageEnabled: true,
    overusageRates: {
      computePerHour: 0.02, // $0.02/hour beyond 2h/day
      storagePerGb: 0.05   // $0.05/GB/month beyond 5GB
    },
    ramTiers: ['4gb', '8gb', '16gb', '32gb'],
    description: 'No ads, overusage unlocked, RAM upgrades available'
  }
};

// Track table initialization
let tablesReady = false;

async function ensureTable() {
  if (tablesReady) return;

  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS user_subscriptions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        tier VARCHAR(50) NOT NULL DEFAULT 'free',
        polar_subscription_id VARCHAR(255),
        polar_customer_id VARCHAR(255),
        status VARCHAR(50) DEFAULT 'active',
        started_at TIMESTAMP DEFAULT NOW(),
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query('CREATE INDEX IF NOT EXISTS idx_user_subs_user ON user_subscriptions(user_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_user_subs_tier ON user_subscriptions(tier)');

    tablesReady = true;
  } catch (error) {
    log.error('[TierService] Failed to ensure table', { error: error.message });
    throw error;
  }
}

/**
 * Get user's current tier
 * @param {string} userId
 * @returns {string} 'free' or 'enterprise'
 */
async function getUserTier(userId) {
  await ensureTable();

  if (!userId) throw new Error('User ID is required');

  try {
    const result = await db.query(
      `SELECT tier, status FROM user_subscriptions
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    if (result.rows.length > 0 && result.rows[0].tier === 'enterprise') {
      return 'enterprise';
    }

    return 'free';
  } catch (error) {
    log.warn('[TierService] Failed to get tier, defaulting to free', { userId, error: error.message });
    return 'free';
  }
}

/**
 * Get full tier details for a user
 * @param {string} userId
 * @returns {Object} Tier configuration + subscription info
 */
async function getUserTierDetails(userId) {
  await ensureTable();

  if (!userId) throw new Error('User ID is required');

  try {
    const tier = await getUserTier(userId);
    const config = TIER_CONFIG[tier];

    const subResult = await db.query(
      `SELECT * FROM user_subscriptions
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    const subscription = subResult.rows[0] || null;

    return {
      tier,
      config,
      subscription: subscription ? {
        id: subscription.id,
        polarSubscriptionId: subscription.polar_subscription_id,
        status: subscription.status,
        startedAt: subscription.started_at,
        expiresAt: subscription.expires_at
      } : null
    };
  } catch (error) {
    log.error('[TierService] Failed to get tier details', { userId, error: error.message });
    throw error;
  }
}

/**
 * Upgrade user to enterprise tier
 * @param {string} userId
 * @param {string} polarSubscriptionId - Polar.sh subscription ID
 * @param {string} polarCustomerId - Polar.sh customer ID
 */
async function upgradeTier(userId, polarSubscriptionId, polarCustomerId) {
  await ensureTable();

  if (!userId) throw new Error('User ID is required');

  try {
    // Deactivate any existing subscriptions
    await db.query(
      `UPDATE user_subscriptions SET status = 'superseded', updated_at = NOW()
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    );

    // Create new enterprise subscription
    const result = await db.query(
      `INSERT INTO user_subscriptions (user_id, tier, polar_subscription_id, polar_customer_id, status, started_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING *`,
      [userId, 'enterprise', polarSubscriptionId || null, polarCustomerId || null, 'active']
    );

    log.info('[TierService] User upgraded to enterprise', {
      userId, polarSubscriptionId
    });

    return {
      tier: 'enterprise',
      subscription: result.rows[0]
    };
  } catch (error) {
    log.error('[TierService] Failed to upgrade tier', { userId, error: error.message });
    throw error;
  }
}

/**
 * Downgrade user to free tier
 * @param {string} userId
 */
async function downgradeTier(userId) {
  await ensureTable();

  if (!userId) throw new Error('User ID is required');

  try {
    // Deactivate enterprise subscription
    await db.query(
      `UPDATE user_subscriptions SET status = 'cancelled', updated_at = NOW()
       WHERE user_id = $1 AND status = 'active' AND tier = 'enterprise'`,
      [userId]
    );

    // Create free tier record
    await db.query(
      `INSERT INTO user_subscriptions (user_id, tier, status, started_at)
       VALUES ($1, 'free', 'active', NOW())`,
      [userId]
    );

    log.info('[TierService] User downgraded to free', { userId });

    return { tier: 'free' };
  } catch (error) {
    log.error('[TierService] Failed to downgrade tier', { userId, error: error.message });
    throw error;
  }
}

/**
 * Check current usage against limits
 * @param {string} userId
 * @returns {Object} Usage vs limits
 */
async function checkLimits(userId) {
  await ensureTable();

  if (!userId) throw new Error('User ID is required');

  try {
    const tier = await getUserTier(userId);
    const config = TIER_CONFIG[tier];

    // Get today's compute usage
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const computeResult = await db.query(
      `SELECT COALESCE(SUM(
        EXTRACT(EPOCH FROM (COALESCE(last_activity, NOW()) - start_time)) / 3600
      ), 0) as hours_used
       FROM os_sessions
       WHERE user_id = $1 AND start_time >= $2`,
      [userId, todayStart.toISOString()]
    );

    const hoursUsedToday = parseFloat(computeResult.rows[0]?.hours_used || 0);

    // Get storage usage
    const storageResult = await db.query(
      `SELECT COALESCE(SUM(size_bytes), 0) as total_bytes
       FROM snapshots WHERE user_id = $1 AND status = 'completed'`,
      [userId]
    );

    const storageUsedGb = parseFloat(storageResult.rows[0]?.total_bytes || 0) / (1024 * 1024 * 1024);

    const isOverDailyLimit = hoursUsedToday >= config.dailyHours;
    const isOverStorageLimit = storageUsedGb >= config.storageGb;

    return {
      tier,
      compute: {
        usedHoursToday: parseFloat(hoursUsedToday.toFixed(2)),
        limitHours: config.dailyHours,
        remaining: Math.max(0, parseFloat((config.dailyHours - hoursUsedToday).toFixed(2))),
        isOverLimit: isOverDailyLimit,
        overusageAllowed: config.overusageEnabled
      },
      storage: {
        usedGb: parseFloat(storageUsedGb.toFixed(2)),
        limitGb: config.storageGb,
        remaining: Math.max(0, parseFloat((config.storageGb - storageUsedGb).toFixed(2))),
        isOverLimit: isOverStorageLimit,
        overusageAllowed: config.overusageEnabled
      },
      ads: config.hasAds,
      overusageEnabled: config.overusageEnabled
    };
  } catch (error) {
    log.error('[TierService] Failed to check limits', { userId, error: error.message });
    throw error;
  }
}

/**
 * Get tier configuration (public)
 */
function getTierConfig() {
  return TIER_CONFIG;
}

// ============================================
// WORKSPACE-SCOPED TIER FUNCTIONS (Cloud OS v2)
// ============================================

/**
 * Get workspace's current tier from workspace_subscriptions table
 * @param {number} workspaceId
 * @returns {string} 'free' or 'enterprise'
 */
async function getWorkspaceTier(workspaceId) {
  await ensureTable();

  if (!workspaceId) throw new Error('Workspace ID is required');

  try {
    const result = await db.query(
      `SELECT tier, status FROM workspace_subscriptions
       WHERE workspace_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [workspaceId]
    );

    if (result.rows.length > 0 && result.rows[0].tier === 'enterprise') {
      return 'enterprise';
    }

    // Fallback: check workspace plan column
    const wsResult = await db.query(
      `SELECT plan FROM workspaces WHERE id = $1`,
      [workspaceId]
    );

    if (wsResult.rows.length > 0 && wsResult.rows[0].plan === 'enterprise') {
      return 'enterprise';
    }

    return 'free';
  } catch (error) {
    log.warn('[TierService] Failed to get workspace tier, defaulting to free', { workspaceId, error: error.message });
    return 'free';
  }
}

/**
 * Check workspace limits - returns plan, daily usage, remaining, ramTier
 * @param {number|string} workspaceIdOrUserId - Workspace ID (number) or User ID (string, for backward compat)
 * @returns {Object} { plan, dailyUsage, remaining, ramTier, compute, storage, ads, overusageEnabled }
 */
async function checkWorkspaceLimits(workspaceId) {
  await ensureTable();

  if (!workspaceId) throw new Error('Workspace ID is required');

  try {
    const tier = await getWorkspaceTier(workspaceId);
    const config = TIER_CONFIG[tier];

    // Get workspace RAM tier
    let ramTier = '4gb';
    try {
      const wsResult = await db.query(
        `SELECT ram_tier FROM workspace_subscriptions
         WHERE workspace_id = $1 AND status = 'active'
         ORDER BY created_at DESC LIMIT 1`,
        [workspaceId]
      );
      if (wsResult.rows.length > 0 && wsResult.rows[0].ram_tier) {
        ramTier = wsResult.rows[0].ram_tier;
      }
    } catch (e) {
      // Ignore - default to 4gb
    }

    // Validate RAM tier for free plan
    if (tier === 'free') {
      ramTier = '4gb'; // Free plan locked to 4GB
    }

    // Get today's compute usage from workspace_usage_daily
    const todayStart = new Date().toISOString().split('T')[0];
    let hoursUsedToday = 0;

    try {
      const computeResult = await db.query(
        `SELECT COALESCE(compute_seconds, 0) as compute_seconds
         FROM workspace_usage_daily
         WHERE workspace_id = $1 AND date = $2`,
        [workspaceId, todayStart]
      );

      if (computeResult.rows.length > 0) {
        hoursUsedToday = parseInt(computeResult.rows[0].compute_seconds || 0) / 3600;
      }
    } catch (e) {
      // Fallback: query os_sessions directly
      try {
        const computeResult = await db.query(
          `SELECT COALESCE(SUM(
            EXTRACT(EPOCH FROM (COALESCE(last_activity, NOW()) - start_time)) / 3600
          ), 0) as hours_used
           FROM os_sessions
           WHERE workspace_id = $1 AND start_time >= $2`,
          [workspaceId, todayStart]
        );
        hoursUsedToday = parseFloat(computeResult.rows[0]?.hours_used || 0);
      } catch (e2) {
        log.warn('[TierService] Failed to get compute usage', { workspaceId, error: e2.message });
      }
    }

    // Get storage usage
    let storageUsedGb = 0;
    try {
      const storageResult = await db.query(
        `SELECT COALESCE(storage_used_bytes, 0) as total_bytes
         FROM workspaces WHERE id = $1`,
        [workspaceId]
      );
      storageUsedGb = parseFloat(storageResult.rows[0]?.total_bytes || 0) / (1024 * 1024 * 1024);
    } catch (e) {
      log.warn('[TierService] Failed to get storage usage', { workspaceId, error: e.message });
    }

    const isOverDailyLimit = hoursUsedToday >= config.dailyHours;
    const isOverStorageLimit = storageUsedGb >= config.storageGb;

    return {
      plan: tier,
      ramTier,
      dailyUsage: parseFloat(hoursUsedToday.toFixed(2)),
      remaining: Math.max(0, parseFloat((config.dailyHours - hoursUsedToday).toFixed(2))),
      compute: {
        usedHoursToday: parseFloat(hoursUsedToday.toFixed(2)),
        limitHours: config.dailyHours,
        remaining: Math.max(0, parseFloat((config.dailyHours - hoursUsedToday).toFixed(2))),
        isOverLimit: isOverDailyLimit,
        overusageAllowed: config.overusageEnabled
      },
      storage: {
        usedGb: parseFloat(storageUsedGb.toFixed(2)),
        limitGb: config.storageGb,
        remaining: Math.max(0, parseFloat((config.storageGb - storageUsedGb).toFixed(2))),
        isOverLimit: isOverStorageLimit,
        overusageAllowed: config.overusageEnabled
      },
      ads: config.hasAds,
      overusageEnabled: config.overusageEnabled
    };
  } catch (error) {
    log.error('[TierService] Failed to check workspace limits', { workspaceId, error: error.message });
    throw error;
  }
}

module.exports = {
  getUserTier,
  getUserTierDetails,
  upgradeTier,
  downgradeTier,
  checkLimits,
  getTierConfig,
  // Workspace-scoped (v2)
  getWorkspaceTier,
  checkWorkspaceLimits,
  TIER_CONFIG,
  ensureTable
};
