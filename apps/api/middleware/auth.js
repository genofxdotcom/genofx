/**
 * Auth Middleware
 * 
 * Centralized authentication exports
 * Compatible with existing auth system
 */

const authMiddleware = require('./authMiddleware');

/**
 * Middleware to extract workspace ID from request
 * Supports: query params, body, headers, or URL params
 * Sets req.workspace = { id, workspace_id, user_id }
 */
const requireWorkspace = (req, res, next) => {
  try {
    // Get workspace ID from various sources
    const workspaceId = 
      req.query.workspaceId ||
      req.body?.workspaceId ||
      req.headers['x-workspace-id'] ||
      req.params.workspaceId ||
      req.workspace?.id;

    if (!workspaceId) {
      return res.status(400).json({ 
        error: 'Workspace ID is required',
        hint: 'Provide workspaceId in query params, request body, or x-workspace-id header'
      });
    }

    // Set workspace on request
    req.workspace = {
      id: workspaceId,
      workspace_id: workspaceId,
      user_id: req.user?.sub || req.user?.id,
    };

    next();
  } catch (error) {
    console.error('[requireWorkspace] Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

/**
 * Optional auth — attaches user if token is present, but doesn't reject unauthenticated requests.
 * Use for endpoints that work differently when user is logged in vs anonymous.
 */
const optionalAuth = (req, res, next) => {
  const authHeader = req.header('Authorization');
  const token = authHeader?.replace('Bearer ', '') || req.header('x-auth-token') || req.cookies?.token;
  if (!token) return next();
  try {
    const localAuthService = require('../services/localAuthService');
    req.user = localAuthService.verifyAccessToken(token);
  } catch (_) {
    // Token invalid or expired — continue without user
  }
  next();
};

// Export as authenticateToken for compatibility
module.exports = {
  authenticateToken: authMiddleware,
  requireAuth: authMiddleware,
  optionalAuth,
  requireWorkspace,
  authorizeWorkspace: requireWorkspace,
  authorize: (roles) => (req, res, next) => next() // Placeholder for role-based auth
};

