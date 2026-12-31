const express = require('express');
const router = express.Router();
const workspaceController = require('../controllers/workspaceController');
const authMiddleware = require('../middleware/authMiddleware');
// cacheMiddleware removed — doesn't exist
const workspacePlanService = require('../services/workspacePlanService');
const usageMeteringService = require('../services/usageMeteringService');
const auditLogService = require('../services/auditLogService');

// All workspace routes require authentication
router.use(authMiddleware);

// Workspace management
router.get('/', workspaceController.getUserWorkspaces);
router.post('/', workspaceController.createWorkspace);
router.put('/:id', workspaceController.updateWorkspace);
router.delete('/:id', workspaceController.deleteWorkspace);

// Members and invitations
router.get('/:id/members', workspaceController.getWorkspaceMembers);
router.post('/:id/members', workspaceController.inviteMember);
router.post('/invitations/accept', workspaceController.acceptInvitation);
router.post('/invitations/reject', workspaceController.rejectInvitation);

// Additional member management
router.post('/:id/leave', workspaceController.leaveWorkspace);
router.delete('/:id/members/:userId', workspaceController.removeMember);
router.put('/:id/members/:userId', workspaceController.updateMember); // Changed from updateMemberRole
router.post('/:id/transfer', workspaceController.transferOwnership);

// Notifications (must be before /:id to avoid being caught as an ID lookup)
router.get('/notifications', workspaceController.getNotifications);
router.put('/notifications/read-all', workspaceController.markAllNotificationsRead);
router.delete('/notifications/read', workspaceController.deleteReadNotifications);
router.put('/notifications/:id/read', workspaceController.markNotificationRead);
router.delete('/notifications/:id', workspaceController.deleteNotification);

// Get workspace by ID (must be LAST GET route to avoid intercepting named routes above)
router.get('/:id', workspaceController.getWorkspaceById);

// ============================================
// API App v2.0 Endpoints
// ============================================

/**
 * GET /api/workspaces/plan
 * Get current workspace plan and limits
 */
router.get('/plan', async (req, res) => {
  try {
    const workspaceId = req.user.workspaceId;
    
    if (!workspaceId) {
      return res.status(400).json({ error: 'No workspace selected' });
    }

    const plan = await workspacePlanService.getPlan(workspaceId);
    const limits = await workspacePlanService.getPlanLimits(plan);

    res.json({
      plan,
      limits: {
        storage_bytes: limits.storage,
        ai_credits_per_month: limits.aiCredits,
        cu_capacity: limits.cuCapacity,
        cu_refill_per_min: limits.cuRefillRate,
        api_rate_limit: limits.apiRateLimit,
        overage_enabled: true, // pay as you go: usage past the allowance is charged to credits
        features: {
          sso: false, // not offered: pay as you go, no paid-only features
          audit_export: false, // not offered: pay as you go, no paid-only features
          priority_support: false, // not offered: pay as you go, no paid-only features
          ads: plan === 'free',
        },
      },
    });
  } catch (error) {
    console.error('[Workspace] Error getting plan:', error);
    res.status(500).json({ error: 'Failed to get workspace plan' });
  }
});

/**
 * GET /api/workspaces/usage
 * Get current workspace usage metrics
 */
router.get('/usage', async (req, res) => {
  try {
    const workspaceId = req.user.workspaceId;
    
    if (!workspaceId) {
      return res.status(400).json({ error: 'No workspace selected' });
    }

    const plan = await workspacePlanService.getPlan(workspaceId);
    const limits = await workspacePlanService.getPlanLimits(plan);
    const usage = await usageMeteringService.getWorkspaceUsage(workspaceId);

    res.json({
      storage: {
        used: usage.storage,
        limit: limits.storage,
        percentage: Math.round((usage.storage / limits.storage) * 100),
        period: 'month',
      },
      ai_credits: {
        used: usage.aiCredits,
        limit: limits.aiCredits,
        percentage: Math.round((usage.aiCredits / limits.aiCredits) * 100),
        period: 'month',
      },
      compute_units: {
        used: usage.computeUnits,
        limit: limits.cuCapacity,
        percentage: Math.round((usage.computeUnits / limits.cuCapacity) * 100),
        period: 'hour',
      },
      api_requests: {
        used: usage.apiRequests,
        limit: limits.apiRateLimit,
        percentage: Math.round((usage.apiRequests / limits.apiRateLimit) * 100),
        period: '10min',
      },
    });
  } catch (error) {
    console.error('[Workspace] Error getting usage:', error);
    res.status(500).json({ error: 'Failed to get workspace usage' });
  }
});

/**
 * GET /api/workspaces/audit-logs
 * Get audit logs for the workspace
 */
router.get('/audit-logs', async (req, res) => {
  try {
    const workspaceId = req.user.workspaceId;
    const { action, resource, startDate, endDate, limit = 50, offset = 0 } = req.query;

    if (!workspaceId) {
      return res.status(400).json({ error: 'No workspace selected' });
    }

    const filters = {
      action: action || undefined,
      resource: resource || undefined,
      startDate: startDate ? new Date(startDate) : undefined,
      endDate: endDate ? new Date(endDate) : undefined,
    };

    const result = await auditLogService.getLogs(workspaceId, {
      ...filters,
      limit: Math.min(parseInt(limit), 100),
      offset: parseInt(offset),
    });

    res.json(result);
  } catch (error) {
    console.error('[Workspace] Error getting audit logs:', error);
    res.status(500).json({ error: 'Failed to get audit logs' });
  }
});

/**
 * POST /api/workspaces/audit-logs
 * Log an action (internal endpoint)
 */
router.post('/audit-logs', async (req, res) => {
  try {
    const workspaceId = req.user.workspaceId;
    const { action, resource, resourceId, resourceName, details, status, errorMessage, cuConsumed } = req.body;

    if (!workspaceId) {
      return res.status(400).json({ error: 'No workspace selected' });
    }

    if (!action || !resource || !resourceId) {
      return res.status(400).json({ error: 'Missing required fields: action, resource, resourceId' });
    }

    const logEntry = await auditLogService.logAction(workspaceId, {
      userId: req.user.id,
      userName: req.user.email,
      action,
      resource,
      resourceId,
      resourceName: resourceName || resourceId,
      details: details || {},
      ipAddress: req.ip,
      status: status || 'success',
      errorMessage: errorMessage || null,
      cuConsumed: cuConsumed || 0,
    });

    res.status(201).json(logEntry);
  } catch (error) {
    console.error('[Workspace] Error logging action:', error);
    res.status(500).json({ error: 'Failed to log action' });
  }
});

module.exports = router;
