/**
 * Quota Service — thin wrapper over usageTrackingService
 * Keeps backward-compatible API for existing callers (driveRoutes, databaseRoutes, etc.)
 */
const usageTracking = require('./usageTrackingService');

const quotaService = {
  getUsage: async (workspaceId) => {
    const u = await usageTracking.getUsageWithLimits(workspaceId);
    return {
      drive:    { used: u.storage.used,   limit: u.storage.limit },
      database: { used: u.database.used,  limit: u.database.limit },
      api:      { used: u.api.used,       limit: u.api.limit },
      bandwidth:{ used: u.bandwidth.used, limit: u.bandwidth.limit },
      actions:  { used: u.actions.used,   limit: u.actions.limit },
    };
  },

  trackUsage: async (workspaceId, category, amount) => {
    // Map legacy category names
    const map = { drive: 'storage', database: 'database', ai: 'api' };
    return usageTracking.trackUsage(workspaceId, map[category] || category, amount);
  },

  checkQuota: async (workspaceId, category, requiredAmount = 0) => {
    const map = { drive: 'storage', database: 'database', ai: 'api' };
    return usageTracking.checkQuota(workspaceId, map[category] || category, requiredAmount);
  },
};

module.exports = quotaService;
