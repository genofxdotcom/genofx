/**
 * sharedAccess — enforce the Account Sharing (teams) permissions.
 *
 * A shared user switches into an owner's account by sending `x-genofx-act-as: <owner_id>`.
 * This middleware (after requireAuth) verifies the invitee has active shared access and
 * scopes every service route via `requireService(<service>)`.
 *
 * Permissions are a per-service list (not 3 booleans), so adding a new service = add one
 * string to SERVICES and one requireService() on its route. `req.user` is rewritten to the
 * owner so the existing ownership checks keep working unchanged.
 */
const db = require('../config/db');

// The services a shared user can be granted. Keep in sync with the MCP tool groups.
const SERVICES = ['ai', 'functions', 'pages', 'database', 'storage', 'email', 'hosting', 'jobs', 'secrets', 'domains', 'marketplace'];

// Legacy booleans -> service list, for accounts created before the per-service model.
function servicesFromLegacy({ can_use_apps, can_use_compute, can_access_files }) {
  const s = new Set();
  if (can_use_apps) ['ai', 'hosting', 'pages', 'database', 'marketplace'].forEach((x) => s.add(x));
  if (can_use_compute) ['functions', 'jobs'].forEach((x) => s.add(x));
  if (can_access_files) s.add('storage');
  return [...s];
}

function servicesOf(row) {
  if (Array.isArray(row.services) && row.services.length) return row.services;
  return servicesFromLegacy(row);
}

/** Resolve `x-genofx-act-as` into a scoped owner context. Run AFTER requireAuth. */
async function resolveSharedAccess(req, res, next) {
  const actAs = req.headers['x-genofx-act-as'];
  if (!actAs || actAs === (req.user.sub || req.user.id)) return next();
  try {
    const { rows } = await db.query(
      `SELECT services, can_use_apps, can_use_compute, can_access_files
       FROM account_shared_access WHERE owner_id=$1 AND invitee_id=$2 AND status='active'`,
      [actAs, req.user.sub || req.user.id]
    );
    if (!rows[0]) return res.status(403).json({ error: 'You do not have shared access to this account', code: 'no_shared_access' });
    req.actingAs = actAs;
    req.sharedServices = servicesOf(rows[0]);
    // Rewrite the principal to the owner so downstream ownership checks work unchanged.
    req.user = { ...req.user, sub: actAs, id: actAs };
    return next();
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

/** Gate a service route: a shared (acting-as) user must have this service granted. */
function requireService(service) {
  return (req, res, next) => {
    if (!req.actingAs) return next();               // own account = full access
    if (req.sharedServices.includes(service)) return next();
    return res.status(403).json({ error: `Shared access does not include "${service}"`, code: 'service_not_shared' });
  };
}

module.exports = { resolveSharedAccess, requireService, SERVICES, servicesFromLegacy, servicesOf };