/**
 * Workspace Scope Middleware
 * 
 * Extracts workspaceId from the request, validates that the authenticated user
 * is a member of the workspace, and attaches workspace context to req.workspace.
 * 
 * Requirements: 12.1, 8.6
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

/**
 * Express middleware that validates workspace membership and attaches context.
 * 
 * Extracts workspaceId from:
 *   1. req.body.workspaceId
 *   2. req.params.workspaceId
 *   3. req.query.workspaceId
 * 
 * Validates the authenticated user (req.user) is a member of the workspace.
 * Attaches workspace context to req.workspace: { id, name, plan, ram_tier }
 * 
 * Returns:
 *   - 400 if workspaceId is missing
 *   - 403 if user is not a member of the workspace
 */
async function workspaceScopeMiddleware(req, res, next) {
  try {
    // Extract workspaceId from request
    const workspaceId = req.body?.workspaceId || req.params?.workspaceId || req.query?.workspaceId;

    if (!workspaceId) {
      return res.status(400).json({
        success: false,
        error: 'workspaceId is required',
        hint: 'Provide workspaceId in request body, URL params, or query string'
      });
    }

    // Get the authenticated user ID
    const userId = req.user?.id || req.user?.sub || req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    // Validate user is a member of the workspace
    const memberResult = await db.query(
      `SELECT wm.role, wm.session_access, w.id, w.name, w.plan, w.ram_tier
       FROM workspace_members wm
       INNER JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.workspace_id = $1 AND wm.user_id = $2`,
      [workspaceId, userId]
    );

    if (memberResult.rows.length === 0) {
      log.warn('[WorkspaceScope] Access denied - user not a member', {
        workspaceId,
        userId
      });

      return res.status(403).json({
        success: false,
        error: 'Access denied. You are not a member of this workspace.'
      });
    }

    const member = memberResult.rows[0];

    // Attach workspace context to request
    req.workspace = {
      id: member.id,
      name: member.name,
      plan: member.plan || 'free',
      ram_tier: member.ram_tier || '4gb'
    };

    // Attach member context for role checks in route handlers
    req.workspaceMember = {
      userId,
      role: member.role,
      session_access: member.session_access
    };

    log.debug('[WorkspaceScope] Workspace context attached', {
      workspaceId: member.id,
      userId,
      role: member.role
    });

    next();
  } catch (error) {
    log.error('[WorkspaceScope] Error validating workspace membership', {
      error: error.message,
      stack: error.stack
    });
    return res.status(500).json({
      success: false,
      error: 'Internal server error while validating workspace access'
    });
  }
}

module.exports = workspaceScopeMiddleware;
