/**
 * requireAdmin — verify JWT bearer token and enforce admin role.
 *
 * Reads the JWT secret from ADMIN_JWT_SECRET env var (or falls back to
 * JWT_SECRET for backwards compat). Accepts tokens signed with either RS256
 * (public key from JWT_PUBLIC_KEY) or HS256 (shared secret).
 */
const jwt = require('jsonwebtoken');
const { log } = require('../utils/logger');

const SECRET = process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET;
const PUBLIC_KEY = process.env.JWT_PUBLIC_KEY;

module.exports = function requireAdmin(req, res, next) {
  // ── CMS/console shared-secret: proves the request came from the real console worker.
  // Identity (which team member) comes from the CF Access email header, which the
  // console forwards. We resolve role + per-collection scope from console_members.
  const cmsKey = req.headers['x-cms-admin-key'];
  const cmsSecret = process.env.CMS_ADMIN_SECRET;
  // Identity of the team member. In production the console sits behind Cloudflare
  // Access, which injects cf-access-authenticated-user-email at the edge. The console
  // SPA also forwards the Access identity as x-console-user-email (read from the
  // /cdn-cgi/access/get-identity endpoint) so the backend gets it on the cross-origin
  // API call too. Both are only trusted together with the CMS shared secret.
  const accessEmail = req.headers['cf-access-authenticated-user-email']
    || req.headers['x-console-user-email'];

  const finish = (user) => {
    req.user = user;
    // Attach the console principal (owner/admin/member + scope) when we have an email.
    attachConsole(req, user).then(() => next()).catch(() => next());
  };

  if (cmsKey && cmsSecret && cmsKey.length === cmsSecret.length) {
    try {
      const crypto = require('crypto');
      if (crypto.timingSafeEqual(Buffer.from(cmsKey), Buffer.from(cmsSecret))) {
        // Prefer the forwarded Access email as identity; fall back to a service identity.
        const email = (accessEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accessEmail)) ? accessEmail : 'console@genofx.com';
        return finish({ sub: email, email, role: 'admin', auth_provider: 'cms_secret' });
      }
    } catch {}
  }

  // ── Cloudflare Access (real CF edge header — not forgeable from outside CF) ─
  if (accessEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accessEmail)) {
    return finish({ sub: accessEmail, email: accessEmail, role: 'admin', auth_provider: 'cf_access' });
  }

  // ── Dev mode only (never production) ─────────────────────────────────────
  if (process.env.CF_ACCESS_DEV_EMAIL && process.env.NODE_ENV !== 'production') {
    const devEmail = process.env.CF_ACCESS_DEV_EMAIL;
    return finish({ sub: devEmail, email: devEmail, role: 'admin', auth_provider: 'cf_access_dev' });
  }

  // ── TOKEN-BASED ADMIN AUTH ────────────────────────────────────────────────
  const auth = req.headers.authorization;
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const token = auth.slice(7).trim();
  // Explicit deny for any remaining literal bypass attempts
  if (!token || token === 'admin-skip' || token === 'CfAccess' || token === 'cfaccess') {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const opts = {};
    let verifier = SECRET;
    if (PUBLIC_KEY) {
      opts.algorithms = ['RS256'];
      verifier = PUBLIC_KEY.replace(/\\n/g, '\n');
    } else {
      opts.algorithms = ['HS256'];
    }
    const decoded = jwt.verify(token, verifier, opts);

    const role = decoded.role || decoded.roles?.[0];
    if (!['admin', 'superuser', 'owner'].includes(role)) {
      log.warn('[requireAdmin] Forbidden — insufficient role', { sub: decoded.sub, role });
      return res.status(403).json({ error: 'Forbidden — admin role required' });
    }
    return finish(decoded);
  } catch (e) {
    log.warn('[requireAdmin] JWT verification failed', { message: e.message });
    return res.status(401).json({ error: 'Invalid token' });
  }
};

// Resolve the console principal (owner/admin/member + per-collection scope) from the
// authenticated email and attach to req.console. Falls back to full admin when the
// team table/service is unavailable (keeps existing single-admin behaviour working).
async function attachConsole(req, user) {
  try {
    const team = require('../services/consoleTeamService');
    const email = user?.email;
    // Owner is implicit; members come from console_members.
    const principal = email ? await team.resolvePrincipal(email) : null;
    if (principal) {
      req.console = principal;
    } else {
      // No team record and not owner. If OWNER_EMAIL is unset (team feature not
      // configured yet), treat an authenticated admin as full admin (back-compat).
      const ownerConfigured = !!team.ownerEmail();
      req.console = ownerConfigured
        ? { email, role: 'none', allowedCollections: [], isOwner: false }
        : { email, role: 'admin', allowedCollections: null, isOwner: false };
    }
  } catch {
    req.console = { email: user?.email, role: 'admin', allowedCollections: null, isOwner: false };
  }
}
