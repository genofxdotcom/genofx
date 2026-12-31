/**
 * Workspace Plan Service
 * Handles plan resolution, workspace limits, and metered overage logic.
 *
 * Workspace limit rule:
 * - Free: 1 workspace. Upgrading gives +1 free workspace per paid workspace.
 *   e.g. 1 paid = 1 free + 1 paid = 2 total. 2 paid = 1 free + 2 paid = 3 total.
 */

const { PLAN_LIMITS } = require('../config/plans');
const { query } = require('../config/db');

const DEFAULT_PLAN = 'free';

const normalizePlan = (plan) => {
    const key = (plan || DEFAULT_PLAN).toLowerCase();
    return PLAN_LIMITS[key] ? key : DEFAULT_PLAN;
};

const getWorkspacePlan = async (workspaceId) => {
    if (!workspaceId) return DEFAULT_PLAN;
    try {
        const result = await query('SELECT plan FROM workspaces WHERE id = $1', [workspaceId]);
        return normalizePlan(result.rows[0]?.plan);
    } catch (error) {
        console.warn('[workspacePlanService] Failed to resolve plan', error.message);
        return DEFAULT_PLAN;
    }
};

const getPlan = async (workspaceId) => {
    return await getWorkspacePlan(workspaceId);
};

const getPlanLimits = async (plan) => {
    const normalizedPlan = normalizePlan(plan);
    const limits = PLAN_LIMITS[normalizedPlan] || PLAN_LIMITS[DEFAULT_PLAN];
    return {
        storage: limits.storage || 5368709120, // 5GB default
        aiCredits: limits.aiCredits || 50,
        cuCapacity: limits.cuCapacity || 100,
        cuRefillRate: limits.cuRefillRate || 1.7,
        apiRateLimit: normalizedPlan === 'enterprise' ? 300 : 120,
    };
};

const getWorkspacePlanLimits = async (workspaceId) => {
    const plan = await getWorkspacePlan(workspaceId);
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS[DEFAULT_PLAN];
    return { plan, limits };
};

/**
 * Calculate max workspaces a user can have.
 * Rule: 1 free workspace always. +1 workspace per paid workspace.
 * So: 0 paid = 1 total, 1 paid = 2 total, 2 paid = 3 total, etc.
 */
const getUserWorkspaceLimit = async (userId) => {
    try {
        const result = await query(
            `SELECT COUNT(*) as paid_count FROM workspaces w
             INNER JOIN workspace_members wm ON w.id = wm.workspace_id
             WHERE wm.user_id = $1 AND wm.role = 'owner' AND w.plan != 'free' AND w.plan IS NOT NULL`,
            [userId]
        );
        const paidCount = parseInt(result.rows[0]?.paid_count || 0, 10);
        // 1 free + paidCount paid = paidCount + 1 total
        return paidCount + 1;
    } catch (error) {
        console.warn('[workspacePlanService] Failed to get workspace limit', error.message);
        return 1; // Default: 1 workspace
    }
};

/**
 * Check if user can create another workspace.
 */
const canCreateWorkspace = async (userId) => {
    const limit = await getUserWorkspaceLimit(userId);
    const result = await query(
        `SELECT COUNT(*) as total FROM workspaces w
         INNER JOIN workspace_members wm ON w.id = wm.workspace_id
         WHERE wm.user_id = $1 AND wm.role = 'owner'`,
        [userId]
    );
    const current = parseInt(result.rows[0]?.total || 0, 10);
    return { allowed: current < limit, current, limit };
};

/**
 * Metered overage pricing (per unit above quota)
 */
const OVERAGE_RATES = {
    actions:   0.0005,  // $0.0005 per action
    storage:   0.015,   // $0.015 per GB/month
    database:  0.00005, // $0.00005 per 1K rows
    bandwidth: 0.03,    // $0.03 per GB
    api:       0.0003,  // $0.0003 per API call
    ai:        0.01,    // $0.01 per AI message
};

const getOverageRate = (category) => OVERAGE_RATES[category] || 0;

module.exports = {
    getWorkspacePlan,
    getPlan,
    getPlanLimits,
    getWorkspacePlanLimits,
    getUserWorkspaceLimit,
    canCreateWorkspace,
    getOverageRate,
    OVERAGE_RATES,
};
