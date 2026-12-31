/**
 * Credit System Service
 * 
 * Manages daily and purchased credit allocation, deduction, and tracking.
 * 
 * Credit System Rules:
 * - Free tier: 1000 credits/day, expires at midnight UTC
 * - Enterprise tier: $5/month base + usage-based
 * - 20 credits per user request (flat rate)
 * - Only logged-in users get daily credits
 * - Unused credits expire at midnight UTC
 * - No carryover between days
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');

/**
 * Get current credit status for a user
 * 
 * @param {number} userId - User ID
 * @param {number} workspaceId - Workspace ID
 * @returns {Promise<Object>} Credit status object
 */
async function getCreditsStatus(userId, workspaceId) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    const result = await query(
      `SELECT 
        credits_allocated as dailyCredits,
        credits_used as creditsUsed,
        credits_remaining as creditsRemaining,
        purchased_credits as purchasedCredits,
        expiration_timestamp as expirationTime
       FROM user_credits
       WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
      [userId, workspaceId, today]
    );

    if (result.rows.length === 0) {
      // No record for today, return zero status
      return {
        dailyCredits: 0,
        purchasedCredits: 0,
        totalCredits: 0,
        creditsUsed: 0,
        creditsRemaining: 0,
        expirationTime: null,
      };
    }

    const row = result.rows[0];
    const expirationTime = row.expirationtime;
    
    // Check if daily credits have expired
    if (expirationTime && new Date() > new Date(expirationTime)) {
      // Daily credits expired, reset them
      await query(
        `UPDATE user_credits
         SET credits_allocated = 0, credits_remaining = 0, credits_used = 0
         WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
        [userId, workspaceId, today]
      );
      
      return {
        dailyCredits: 0,
        purchasedCredits: row.purchasedcredits || 0,
        totalCredits: row.purchasedcredits || 0,
        creditsUsed: 0,
        creditsRemaining: row.purchasedcredits || 0,
        expirationTime: null,
      };
    }

    const totalCredits = (row.dailycredits || 0) + (row.purchasedcredits || 0);

    return {
      dailyCredits: row.dailycredits || 0,
      purchasedCredits: row.purchasedcredits || 0,
      totalCredits,
      creditsUsed: row.creditsused || 0,
      creditsRemaining: row.creditsremaining || 0,
      expirationTime,
    };
  } catch (error) {
    log.error('Error getting credits status', { userId, workspaceId, error: error.message });
    throw new Error(`Failed to get credits status: ${error.message}`);
  }
}

/**
 * Allocate daily credits for a user
 * Only for logged-in users, expires at midnight UTC
 * 
 * @param {number} userId - User ID
 * @param {number} workspaceId - Workspace ID
 * @returns {Promise<Object>} Allocation result
 */
async function allocateDailyCredits(userId, workspaceId) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    // Check if already allocated today
    const existing = await query(
      `SELECT id FROM user_credits
       WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
      [userId, workspaceId, today]
    );

    if (existing.rows.length > 0) {
      // Already allocated today
      return {
        allocated: false,
        message: 'Credits already allocated for today',
      };
    }

    // Calculate midnight UTC for today
    const now = new Date();
    const tomorrowMidnightUTC = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0
    ));

    // Insert new daily credit allocation
    const dailyCreditsAmount = parseInt(process.env.DAILY_FREE_CREDITS || '1000');
    const result = await query(
      `INSERT INTO user_credits 
       (user_id, workspace_id, date, credits_allocated, credits_used, credits_remaining, purchased_credits, expiration_timestamp)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING credits_allocated, expiration_timestamp`,
      [userId, workspaceId, today, dailyCreditsAmount, 0, dailyCreditsAmount, 0, tomorrowMidnightUTC]
    );

    return {
      allocated: true,
      allocatedCredits: result.rows[0].credits_allocated,
      expirationTimestamp: result.rows[0].expiration_timestamp,
    };
  } catch (error) {
    log.error('Error allocating daily credits', { userId, workspaceId, error: error.message });
    throw new Error(`Failed to allocate daily credits: ${error.message}`);
  }
}

/**
 * Deduct credits from user account
 * Deducts from purchased credits first, then daily credits
 * 
 * @param {number} userId - User ID
 * @param {number} workspaceId - Workspace ID
 * @param {number} creditsToDeduct - Number of credits to deduct
 * @returns {Promise<Object>} Deduction result
 */
async function deductCredits(userId, workspaceId, creditsToDeduct) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    // Get current credit status
    const status = await query(
      `SELECT purchased_credits, credits_remaining, credits_used
       FROM user_credits
       WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
      [userId, workspaceId, today]
    );

    if (status.rows.length === 0) {
      throw new Error('No credit record found for today');
    }

    const row = status.rows[0];
    const purchasedCredits = row.purchased_credits || 0;
    const dailyCreditsRemaining = row.credits_remaining || 0;
    const totalAvailable = purchasedCredits + dailyCreditsRemaining;

    // Check if sufficient credits
    if (totalAvailable < creditsToDeduct) {
      throw new Error(`Insufficient credits. Available: ${totalAvailable}, Requested: ${creditsToDeduct}`);
    }

    let newPurchasedCredits = purchasedCredits;
    let newDailyCreditsRemaining = dailyCreditsRemaining;

    // Deduct from purchased credits first
    if (newPurchasedCredits >= creditsToDeduct) {
      newPurchasedCredits -= creditsToDeduct;
    } else {
      // Deduct remaining from daily credits
      const remainingToDeduct = creditsToDeduct - newPurchasedCredits;
      newPurchasedCredits = 0;
      newDailyCreditsRemaining -= remainingToDeduct;
    }

    // Update database
    const result = await query(
      `UPDATE user_credits
       SET purchased_credits = $1, credits_remaining = $2, credits_used = credits_used + $3
       WHERE user_id = $4 AND workspace_id = $5 AND date = $6
       RETURNING credits_remaining, purchased_credits`,
      [newPurchasedCredits, newDailyCreditsRemaining, creditsToDeduct, userId, workspaceId, today]
    );

    return {
      success: true,
      creditsDeducted: creditsToDeduct,
      remainingCredits: result.rows[0].credits_remaining + result.rows[0].purchased_credits,
    };
  } catch (error) {
    log.error('Error deducting credits', { userId, workspaceId, creditsToDeduct, error: error.message });
    throw new Error(`Failed to deduct credits: ${error.message}`);
  }
}

/**
 * Refund credits on failure
 * Adds credits back to purchased credits
 * 
 * @param {number} userId - User ID
 * @param {number} workspaceId - Workspace ID
 * @param {number} creditsToRefund - Number of credits to refund
 * @returns {Promise<Object>} Refund result
 */
async function refundCredits(userId, workspaceId, creditsToRefund) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    // Update database - add credits back to purchased credits
    const result = await query(
      `UPDATE user_credits
       SET purchased_credits = purchased_credits + $1, credits_used = credits_used - $2
       WHERE user_id = $3 AND workspace_id = $4 AND date = $5
       RETURNING purchased_credits, credits_remaining`,
      [creditsToRefund, creditsToRefund, userId, workspaceId, today]
    );

    if (result.rows.length === 0) {
      throw new Error('No credit record found for today');
    }

    const newBalance = result.rows[0].purchased_credits + result.rows[0].credits_remaining;

    return {
      success: true,
      creditsRefunded: creditsToRefund,
      newBalance,
    };
  } catch (error) {
    log.error('Error refunding credits', { userId, workspaceId, creditsToRefund, error: error.message });
    throw new Error(`Failed to refund credits: ${error.message}`);
  }
}

/**
 * Check if user has enough credits
 * 
 * @param {number} userId - User ID
 * @param {number} workspaceId - Workspace ID
 * @param {number} creditsNeeded - Number of credits needed
 * @returns {Promise<boolean>} True if user has enough credits
 */
async function hasEnoughCredits(userId, workspaceId, creditsNeeded) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    
    const result = await query(
      `SELECT purchased_credits, credits_remaining
       FROM user_credits
       WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
      [userId, workspaceId, today]
    );

    if (result.rows.length === 0) {
      return false;
    }

    const row = result.rows[0];
    const totalAvailable = (row.purchased_credits || 0) + (row.credits_remaining || 0);

    return totalAvailable >= creditsNeeded;
  } catch (error) {
    log.error('Error checking credits', { userId, workspaceId, creditsNeeded, error: error.message });
    return false;
  }
}

/**
 * Reset daily credits at midnight UTC
 * Scheduled job that:
 * - Expires unused daily credits
 * - Allocates new daily credits for next day
 * 
 * @returns {Promise<Object>} Reset result
 */
async function resetDailyCredits() {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Get all users with credits from today
    const usersResult = await query(
      `SELECT DISTINCT user_id, workspace_id FROM user_credits WHERE date = $1`,
      [today]
    );

    let resetCount = 0;
    let allocatedCount = 0;

    // For each user, allocate new daily credits for tomorrow
    for (const row of usersResult.rows) {
      const { user_id, workspace_id } = row;

      // Calculate midnight UTC for tomorrow
      const now = new Date();
      const nextMidnightUTC = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
        0,
        0,
        0
      ));

      try {
        // Check if already allocated for tomorrow
        const existing = await query(
          `SELECT id FROM user_credits WHERE user_id = $1 AND workspace_id = $2 AND date = $3`,
          [user_id, workspace_id, tomorrow]
        );

        if (existing.rows.length === 0) {
          // Allocate new daily credits for tomorrow
          const dailyCreditsAmount = parseInt(process.env.DAILY_FREE_CREDITS || '1000');
          await query(
            `INSERT INTO user_credits 
             (user_id, workspace_id, date, credits_allocated, credits_used, credits_remaining, purchased_credits, expiration_timestamp)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [user_id, workspace_id, tomorrow, dailyCreditsAmount, 0, dailyCreditsAmount, 0, nextMidnightUTC]
          );
          allocatedCount++;
        }
      } catch (error) {
        log.warn('Error allocating credits for user', { user_id, workspace_id, error: error.message });
      }
    }

    resetCount = usersResult.rows.length;

    return {
      success: true,
      usersProcessed: resetCount,
      creditsAllocated: allocatedCount,
    };
  } catch (error) {
    log.error('Error resetting daily credits', { error: error.message });
    throw new Error(`Failed to reset daily credits: ${error.message}`);
  }
}

module.exports = {
  getCreditsStatus,
  allocateDailyCredits,
  deductCredits,
  refundCredits,
  hasEnoughCredits,
  resetDailyCredits,
};
