const localAuthService = require('../services/localAuthService');

// Route prefix -> service, for enforcing shared-access scopes. Add one line per service.
const SERVICE_BY_PREFIX = [
  ['/api/functions', 'functions'],
  ['/api/pages', 'pages'],
  ['/api/hosting', 'hosting'],
  ['/api/db', 'database'],
  ['/api/drive', 'storage'],
  ['/api/jobs', 'jobs'],
  ['/api/secrets', 'secrets'],
  ['/api/domains', 'domains'],
  ['/api/marketplace', 'marketplace'],
  ['/api/ai', 'ai'],
];

function extractToken(req) {
  // 1. Check Authorization header (primary)
  const authHeader = req.header('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.replace('Bearer ', '');
  }

  // 2. Check x-auth-token header
  const xAuthToken = req.header('x-auth-token');
  if (xAuthToken) {
    return xAuthToken;
  }

  // 3. Fallback: check cookies for SSR/cookie-based auth
  if (req.cookies && req.cookies.token) {
    return req.cookies.token;
  }

  return null;
}

async function authMiddleware(req, res, next) {
  const token = extractToken(req);

  if (!token) {
    return res.status(401).json({
      error: 'Token expired or missing',
      code: 'AUTH_TOKEN_REQUIRED',
      message: 'No authentication token provided. Please log in again.',
    });
  }

  // long-lived tokens (CLI, MCP, CI) are checked against their stored hash; everything else is a session JWT
  if (String(token).startsWith('gfx_live_')) {
    const apiTokens = require('../services/apiTokens');
    const tok = await apiTokens.verify(token).catch(() => null);
    if (!tok) return res.status(401).json({ error: 'Token expired or revoked', code: 'TOKEN_INVALID', message: 'This access token is invalid, expired or was revoked.' });
    req.user = tok;
    req.realUser = tok;
    return next();
  }

  try {
    const payload = localAuthService.verifyAccessToken(token);
    req.user = payload;
    req.realUser = payload; // the authenticated identity, kept even when acting as another account
    // Account sharing (teams): a shared user acts on an owner's account via
    // x-genofx-act-as. Verify the grant and scope req.sharedServices for requireService().
    const actAs = req.headers['x-genofx-act-as'];
    if (actAs && actAs !== (payload.sub || payload.id)) {
      const db = require('../config/db');
      const { servicesOf } = require('./sharedAccess');
      const { rows } = await db.query(
        `SELECT services, can_use_apps, can_use_compute, can_access_files
         FROM account_shared_access WHERE owner_id=$1 AND invitee_id=$2 AND status='active'`,
        [actAs, payload.sub || payload.id]
      ).catch(() => ({ rows: [] }));
      if (!rows[0]) return res.status(403).json({ error: 'You do not have shared access to this account', code: 'no_shared_access' });
      req.actingAs = actAs;
      req.sharedServices = servicesOf(rows[0]);
      const url = req.originalUrl || (req.baseUrl || '') + (req.path || '');
      const svc = SERVICE_BY_PREFIX.find(([p]) => url.startsWith(p));
      if (svc && !req.sharedServices.includes(svc[1])) {
        return res.status(403).json({ error: `Shared access does not include "${svc[1]}"`, code: 'service_not_shared' });
      }
      req.user = { ...payload, sub: actAs, id: actAs }; // act on the owner's resources
    }
    return next();
  } catch (error) {
    const isExpired = String(error.message || '').toLowerCase().includes('expired');
    return res.status(401).json({
      error: 'Token expired or missing',
      code: isExpired ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID',
      message: isExpired ? 'Your session has expired. Please log in again.' : 'Invalid authentication token.',
    });
  }
}

authMiddleware.verifyOptionalToken = (token) => {
  if (!token) return null;
  try {
    return localAuthService.verifyAccessToken(token);
  } catch (_) {
    return null;
  }
};

module.exports = authMiddleware;
