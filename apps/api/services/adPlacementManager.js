/**
 * AdPlacementManager - Cloud OS Ad System
 * 
 * Manages ad placements for free tier users.
 * Enterprise users never see ads.
 * 
 * Ad placements:
 * - Wallpaper banner: Every 30 minutes (rotating)
 * - Shown in OS view as overlay
 * 
 * Revenue model:
 * - Google AdSense integration
 * - CPM: $3 average per 1000 impressions
 * - Target: $1.31/user/month revenue
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// Configuration
const AD_INTERVAL_MINUTES = 30; // Show ad every 30 minutes
const AD_DISPLAY_SECONDS = 5; // Auto-hide after 5 seconds

// Track table initialization
let tablesReady = false;

/**
 * Ensure ad tables exist
 */
async function ensureTable() {
  if (tablesReady) return;

  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS ad_impressions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        session_id VARCHAR(255),
        ad_id VARCHAR(255) NOT NULL,
        placement VARCHAR(100) NOT NULL,
        impression_type VARCHAR(50) DEFAULT 'view',
        clicked BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query('CREATE INDEX IF NOT EXISTS idx_ad_imp_user ON ad_impressions(user_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_ad_imp_session ON ad_impressions(session_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_ad_imp_date ON ad_impressions(created_at)');

    tablesReady = true;
  } catch (error) {
    log.error('[AdPlacementManager] Failed to ensure table', { error: error.message });
    throw error;
  }
}

/**
 * Get user's subscription tier
 */
async function getUserTier(userId) {
  try {
    const result = await db.query(
      `SELECT tier FROM user_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    return result.rows.length > 0 && result.rows[0].tier === 'enterprise' ? 'enterprise' : 'free';
  } catch (error) {
    log.warn('[AdPlacementManager] Failed to get tier, defaulting to free', { userId, error: error.message });
    return 'free';
  }
}

/**
 * Check if enough time has passed since last ad
 */
async function shouldShowAd(userId, sessionId) {
  try {
    const result = await db.query(
      `SELECT created_at FROM ad_impressions
       WHERE user_id = $1 AND session_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [userId, sessionId]
    );

    if (result.rows.length === 0) return true;

    const lastAdTime = new Date(result.rows[0].created_at).getTime();
    const elapsed = Date.now() - lastAdTime;
    const intervalMs = AD_INTERVAL_MINUTES * 60 * 1000;

    return elapsed >= intervalMs;
  } catch (error) {
    log.warn('[AdPlacementManager] Failed to check ad timing', { error: error.message });
    return true; // Show ad on error (safe default for revenue)
  }
}

/**
 * Get ad placement for a user session
 * Returns null for enterprise users (no ads ever)
 * 
 * @param {string} userId
 * @param {string} sessionId
 * @returns {Object|null} Ad placement data or null
 */
async function getAdPlacement(userId, sessionId) {
  await ensureTable();

  if (!userId || !sessionId) return null;

  try {
    // Enterprise users never see ads
    const tier = await getUserTier(userId);
    if (tier === 'enterprise') {
      return null;
    }

    // Check if enough time has passed
    const showAd = await shouldShowAd(userId, sessionId);
    if (!showAd) {
      return null;
    }

    // Return ad placement config
    // In production, this would fetch from AdSense API
    const adId = `adsense-${Date.now()}`;

    return {
      adId,
      placement: 'wallpaper_banner',
      displaySeconds: AD_DISPLAY_SECONDS,
      position: 'bottom-right',
      adUnit: process.env.ADSENSE_AD_UNIT || 'ca-pub-XXXXXXXX/YYYYYYYY',
      adClient: process.env.ADSENSE_CLIENT || 'ca-pub-XXXXXXXX',
      closeable: true,
      intervalMinutes: AD_INTERVAL_MINUTES
    };
  } catch (error) {
    log.error('[AdPlacementManager] Failed to get ad placement', {
      userId, sessionId, error: error.message
    });
    return null; // Fail silently - don't break user experience
  }
}

/**
 * Track an ad impression
 * @param {string} userId
 * @param {string} adId
 * @param {string} sessionId
 * @param {string} placement
 */
async function trackImpression(userId, adId, sessionId, placement = 'wallpaper_banner') {
  await ensureTable();

  if (!userId || !adId) return;

  try {
    await db.query(
      `INSERT INTO ad_impressions (user_id, session_id, ad_id, placement, impression_type)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, sessionId || null, adId, placement, 'view']
    );

    log.debug('[AdPlacementManager] Impression tracked', { userId, adId, placement });
  } catch (error) {
    log.warn('[AdPlacementManager] Failed to track impression', {
      userId, adId, error: error.message
    });
    // Non-critical - don't throw
  }
}

/**
 * Track an ad click
 * @param {string} userId
 * @param {string} adId
 * @param {string} sessionId
 */
async function trackClick(userId, adId, sessionId) {
  await ensureTable();

  if (!userId || !adId) return;

  try {
    // Update the most recent impression for this ad to mark as clicked
    await db.query(
      `UPDATE ad_impressions SET clicked = true
       WHERE user_id = $1 AND ad_id = $2 AND session_id = $3
       AND id = (
         SELECT id FROM ad_impressions
         WHERE user_id = $1 AND ad_id = $2 AND session_id = $3
         ORDER BY created_at DESC LIMIT 1
       )`,
      [userId, adId, sessionId]
    );

    log.debug('[AdPlacementManager] Click tracked', { userId, adId });
  } catch (error) {
    log.warn('[AdPlacementManager] Failed to track click', {
      userId, adId, error: error.message
    });
    // Non-critical - don't throw
  }
}

/**
 * Get ad statistics for a user (for billing/analytics)
 * @param {string} userId
 * @param {Date} startDate
 * @param {Date} endDate
 * @returns {Object} Ad stats
 */
async function getAdStats(userId, startDate, endDate) {
  await ensureTable();

  try {
    const result = await db.query(
      `SELECT
         COUNT(*) as total_impressions,
         COUNT(*) FILTER (WHERE clicked = true) as total_clicks,
         COUNT(DISTINCT session_id) as sessions_with_ads
       FROM ad_impressions
       WHERE user_id = $1 AND created_at >= $2 AND created_at <= $3`,
      [userId, startDate, endDate]
    );

    const stats = result.rows[0];
    return {
      totalImpressions: parseInt(stats.total_impressions) || 0,
      totalClicks: parseInt(stats.total_clicks) || 0,
      sessionsWithAds: parseInt(stats.sessions_with_ads) || 0,
      ctr: stats.total_impressions > 0
        ? ((stats.total_clicks / stats.total_impressions) * 100).toFixed(2)
        : '0.00'
    };
  } catch (error) {
    log.error('[AdPlacementManager] Failed to get ad stats', { userId, error: error.message });
    throw error;
  }
}

module.exports = {
  getAdPlacement,
  trackImpression,
  trackClick,
  getAdStats,
  ensureTable
};
