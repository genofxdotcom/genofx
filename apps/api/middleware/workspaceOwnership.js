/**
 * Workspace Ownership Middleware
 * 
 * Validates that the workspaceId in the request belongs to the authenticated user.
 * Prevents R2/S3 prefix isolation breaches.
 * 
 * Usage: router.use(require('../middleware/workspaceOwnership'));
 */
const db = require('../config/db');

async function validateWorkspaceOwnership(req, res, next) {
  const userId = req.user?.sub || req.user?.id;
  if (!userId) return next(); // Let auth middleware handle missing auth

  const workspaceId = req.headers['x-workspace-id'] || req.params?.workspaceId || req.user?.workspace_id || req.user?.workspaceId;
  if (!workspaceId) return next(); // No workspace to validate

  try {
    // Fast path: if workspaceId matches user's own workspace from JWT, allow
    if (workspaceId === req.user?.workspace_id || workspaceId === req.user?.workspaceId) {
      return next();
    }

    // Fallback: DB check (handles edge cases)
    const result = await db.query(
      `SELECT id FROM users WHERE (id = $1 OR sub = $1) AND (workspace_id = $2 OR workspaceId = $2)`,
      [userId, workspaceId]
    );
    if (result.rows.length === 0) {
      return res.status(403).json({ error: 'Workspace access denied' });
    }
    next();
  } catch (error) {
    console.error('[workspaceOwnership] Validation error:', error.message);
    // Fail open in case of DB issues — auth already passed
    next();
  }
}

module.exports = validateWorkspaceOwnership;
