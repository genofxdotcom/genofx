/**
 * Auth Sync Service
 * Shared authentication state between dash.genofx.com and marketing site
 * 
 * Uses HTTP-only secure cookies with domain=.genofx.com for cross-domain sharing
 */

const fs = require('fs');
const path = require('path');

const TOKEN_SECRET = process.env.AUTH_SYNC_SECRET || 'genofx-auth-sync-secret-change-in-prod';
const TOKEN_EXPIRY_HOURS = 24;

/**
 * Generate a signed auth sync token
 * Contains: userId, workspaceId, lastWorkspace, workspaceName
 */
function generateAuthToken(userData) {
  const payload = {
    userId: userData.userId || '',
    userName: userData.userName || '',
    workspaceId: userData.workspaceId || '',
    workspaceName: userData.workspaceName || '',
    lastWorkspace: userData.workspaceId, // For switching
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + TOKEN_EXPIRY_HOURS * 3600000).toISOString()
  };
  
  // Simple HMAC signature (in production, use JWT with RS256)
  const crypto = require('crypto');
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex');
  
  return {
    token: `${Buffer.from(JSON.stringify(payload)).toString('base64')}.${signature}`,
    payload
  };
}

/**
 * Verify and decode an auth sync token
 */
function verifyAuthToken(token) {
  try {
    const [payloadB64, signature] = token.split('.');
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64').toString('utf8'));
    
    // Verify signature
    const crypto = require('crypto');
    const expectedSignature = crypto
      .createHmac('sha256', TOKEN_SECRET)
      .update(JSON.stringify(payload))
      .digest('hex');
    
    if (signature !== expectedSignature) {
      return { valid: false, error: 'Invalid signature' };
    }
    
    // Check expiry
    if (new Date(payload.expiresAt) < new Date()) {
      return { valid: false, error: 'Token expired' };
    }
    
    return { valid: true, payload };
  } catch (error) {
    return { valid: false, error: error.message };
  }
}

/**
 * Express middleware to attach auth state to response
 * Automatically included in all API responses for frontend consumption
 */
function authStateMiddleware(req, res, next) {
  // Extract auth token from cookies
  const authToken = req.cookies?.genofx_auth || req.headers['x-auth-token'];
  
  if (authToken) {
    const verify = verifyAuthToken(authToken);
    if (verify.valid) {
      req.authState = verify.payload;
      res.locals.authState = verify.payload;
    }
  }
  
  next();
}

/**
 * Set auth sync cookie in response
 */
function setAuthCookie(res, userData) {
  const { token, payload } = generateAuthToken(userData);
  
  // Set secure, HTTP-only cookie with .genofx.com domain (server-side verification)
  res.cookie('genofx_auth', token, {
    domain: '.genofx.com',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'strict',
    maxAge: TOKEN_EXPIRY_HOURS * 3600000,
  });

  // Set a non-httpOnly cookie with the JWT access token for cross-subdomain JS reads
  // This allows ads.genofx.com (and other subdomains) to read the auth token from document.cookie
  if (userData.accessToken) {
    res.cookie('genofx_token', userData.accessToken, {
      domain: '.genofx.com',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: false, // JS-readable for cross-subdomain auth
      sameSite: 'lax',
      maxAge: 30 * 24 * 3600000, // 30 days (matches access token TTL)
    });
  }
  
  return payload;
}

/**
 * Clear auth sync cookie
 */
function clearAuthCookie(res) {
  res.clearCookie('genofx_auth', {
    domain: '.genofx.com',
    path: '/'
  });
  res.clearCookie('genofx_token', {
    domain: '.genofx.com',
    path: '/'
  });
}

module.exports = {
  generateAuthToken,
  verifyAuthToken,
  authStateMiddleware,
  setAuthCookie,
  clearAuthCookie
};
