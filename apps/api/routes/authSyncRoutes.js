/**
 * Auth Sync Routes
 * 
 * POST /api/auth-sync/login - Set auth sync cookie after successful login (called by dashboard)
 * GET /api/auth-sync/verify - Verify user is authenticated (used by marketing site)
 * POST /api/auth-sync/logout - Clear auth sync cookie (called by both sites)
 * POST /api/auth-sync/update-workspace - Update active workspace
 */

const express = require('express');
const router = express.Router();
const { setAuthCookie, clearAuthCookie, verifyAuthToken } = require('../services/authSyncService');

/**
 * POST /api/auth-sync/login
 * Called by dashboard after successful login
 * Body: { userId, userName, workspaceId, workspaceName }
 */
router.post('/login', (req, res) => {
  try {
    const { userId, userName, workspaceId, workspaceName, accessToken } = req.body;
    
    if (!userId) {
      return res.status(400).json({ success: false, error: 'userId required' });
    }
    
    // Set auth sync cookie across genofx.com domain
    const payload = setAuthCookie(res, {
      userId,
      userName: userName || '',
      workspaceId: workspaceId || '',
      workspaceName: workspaceName || '',
      accessToken: accessToken || '', // JWT for cross-subdomain JS access
    });
    
    console.log(`[AuthSync] Login: ${userId} workspace=${workspaceId}`);
    
    res.json({
      success: true,
      message: 'Auth sync cookie set',
      payload
    });
  } catch (error) {
    console.error('[AuthSync] Login error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/auth-sync/verify
 * Verify current auth state (used by marketing site navbar)
 * Returns current auth payload if valid, null otherwise
 */
router.get('/verify', (req, res) => {
  try {
    const authToken = req.cookies?.genofx_auth || req.headers['x-auth-token'];
    
    if (!authToken) {
      return res.json({ authenticated: false, user: null });
    }
    
    const verify = verifyAuthToken(authToken);
    
    if (!verify.valid) {
      return res.json({ authenticated: false, user: null });
    }
    
    res.json({
      authenticated: true,
      user: verify.payload
    });
  } catch (error) {
    console.error('[AuthSync] Verify error:', error);
    res.json({ authenticated: false, user: null });
  }
});

/**
 * POST /api/auth-sync/logout
 * Clear auth sync cookie (call from either site)
 */
router.post('/logout', (req, res) => {
  try {
    const userId = req.body?.userId || 'unknown';
    
    clearAuthCookie(res);
    
    console.log(`[AuthSync] Logout: ${userId}`);
    
    res.json({
      success: true,
      message: 'Auth sync cookie cleared'
    });
  } catch (error) {
    console.error('[AuthSync] Logout error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/auth-sync/update-workspace
 * Update active workspace (called when user switches workspace)
 * Body: { userId, workspaceId, workspaceName }
 */
router.post('/update-workspace', (req, res) => {
  try {
    const { userId, workspaceId, workspaceName } = req.body;
    
    if (!userId || !workspaceId) {
      return res.status(400).json({ success: false, error: 'userId and workspaceId required' });
    }
    
    // Set updated auth cookie with new workspace
    const payload = setAuthCookie(res, {
      userId,
      workspaceId,
      workspaceName: workspaceName || ''
    });
    
    console.log(`[AuthSync] Workspace update: ${userId} -> ${workspaceId}`);
    
    res.json({
      success: true,
      message: 'Workspace updated',
      payload
    });
  } catch (error) {
    console.error('[AuthSync] Update workspace error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
