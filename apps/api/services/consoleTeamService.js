/**
 * consoleTeamService.js — Console team management backed by Cloudflare Access.
 *
 * Model (see CONSOLE-TEAM-PLAN.md):
 *   - Cloudflare Access authenticates team members and injects the verified header
 *     Cf-Access-Authenticated-User-Email. Access = identity/login/email.
 *   - This service stores each member's role + per-collection scope in console_members,
 *     and SYNCS the set of team emails to the console Access app's Allow policy via the
 *     Access API, so only team emails can load the console at all.
 *   - Roles: owner (OWNER_EMAIL — implicit, always allowed, only one who manages the team),
 *     admin (all collections, no team mgmt), member (only allowed_collections).
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

const CF_ACCOUNT = process.env.CF_ACCOUNT_ID || '5b49642f856e69ac463af10e6da43323';
const ACCESS_APP_ID = process.env.CF_ACCESS_APP_ID || 'ce3bc916-cbd9-47a5-be30-1115099f3d75';
const ACCESS_POLICY_ID = process.env.CF_ACCESS_POLICY_ID || '029d5bb6-c1a9-4265-bcc9-3d0e3719978d';

function ownerEmail() {
  return (process.env.OWNER_EMAIL || '').trim().toLowerCase();
}
function cfToken() {
  // Dedicated minimal-scope token preferred; fall back to the general CF token.
  return process.env.CF_ACCESS_API_TOKEN || process.env.CF_API_TOKEN || '';
}
function isOwner(email) {
  const o = ownerEmail();
  return !!o && String(email || '').trim().toLowerCase() === o;
}

async function cf(method, path, body) {
  const token = cfToken();
  if (!token) throw new Error('CF Access API token not configured');
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.success) throw new Error(`CF ${method} ${path} → ${JSON.stringify(data.errors || data).slice(0, 200)}`);
  return data.result;
}

// ── Members (RDS) ─────────────────────────────────────────────────────────────
async function listMembers() {
  const r = await db.query(`SELECT id, email, role, allowed_collections, added_by, created_at, updated_at FROM console_members ORDER BY created_at ASC`);
  return r.rows;
}

async function getMemberByEmail(email) {
  if (!email) return null;
  const r = await db.query(`SELECT * FROM console_members WHERE lower(email) = lower($1) LIMIT 1`, [String(email).trim()]);
  return r.rows[0] || null;
}

// Resolve the console principal for a verified Access email: owner | member record | null.
async function resolvePrincipal(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  if (isOwner(e)) return { email: e, role: 'owner', allowedCollections: null, isOwner: true };
  const m = await getMemberByEmail(e);
  if (!m) return null;
  return {
    email: e,
    role: m.role,
    allowedCollections: m.role === 'member' ? (m.allowed_collections || []) : null,
    isOwner: false,
  };
}

async function upsertMember({ email, role, allowedCollections, addedBy, validCollections }) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { const err = new Error('Valid email required'); err.status = 400; throw err; }
  if (isOwner(e)) { const err = new Error('The owner is managed automatically and cannot be added as a member'); err.status = 400; throw err; }
  if (!['admin', 'member'].includes(role)) { const err = new Error('role must be admin or member'); err.status = 400; throw err; }

  let cols = [];
  if (role === 'member') {
    cols = Array.isArray(allowedCollections) ? [...new Set(allowedCollections.map(String))] : [];
    // Invariant: a member must have at least one collection, and all must be real.
    if (validCollections && validCollections.length) {
      cols = cols.filter(c => validCollections.includes(c));
    }
    if (cols.length === 0) { const err = new Error('A member needs at least one allowed collection'); err.status = 400; throw err; }
  }

  const r = await db.query(
    `INSERT INTO console_members (email, role, allowed_collections, added_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE SET role = $2, allowed_collections = $3, updated_at = NOW()
     RETURNING id, email, role, allowed_collections, added_by, created_at, updated_at`,
    [e, role, cols, addedBy || null]
  );
  await syncAccessPolicy().catch(err => log.warn('[consoleTeam] access sync failed', { error: err.message }));
  return r.rows[0];
}

async function removeMember(email) {
  const e = String(email || '').trim().toLowerCase();
  if (isOwner(e)) { const err = new Error('The owner cannot be removed'); err.status = 400; throw err; }
  const r = await db.query(`DELETE FROM console_members WHERE lower(email) = lower($1) RETURNING id`, [e]);
  await syncAccessPolicy().catch(err => log.warn('[consoleTeam] access sync failed', { error: err.message }));
  return !!r.rows[0];
}

// ── Cloudflare Access policy sync ──────────────────────────────────────────────
// The console Access app's Allow policy = account members (owner safety net) + the
// set of team emails. This gates WHO can load the console; per-collection authz is
// enforced in the backend (requireConsole + collection routes).
async function syncAccessPolicy() {
  const members = await listMembers();
  const emails = members.map(m => m.email);
  const o = ownerEmail();
  if (o) emails.push(o);
  const unique = [...new Set(emails.map(e => e.toLowerCase()))];

  const include = [
    // keep account members allowed so the owner never locks themselves out
    { cloudflare_account_member: { account_id: CF_ACCOUNT } },
    ...(unique.length ? [{ email_list: undefined }] : []),
  ].filter(Boolean);
  // Use per-email includes (email_list requires a pre-created list; per-email is simplest).
  const emailIncludes = unique.map(e => ({ email: { email: e } }));

  await cf('PUT', `/accounts/${CF_ACCOUNT}/access/apps/${ACCESS_APP_ID}/policies/${ACCESS_POLICY_ID}`, {
    name: 'GenofX Console — team',
    decision: 'allow',
    include: [{ cloudflare_account_member: { account_id: CF_ACCOUNT } }, ...emailIncludes],
  });
  log.info('[consoleTeam] synced Access policy', { emails: unique.length });
  return { synced: unique.length };
}

module.exports = {
  listMembers, getMemberByEmail, resolvePrincipal, upsertMember, removeMember,
  syncAccessPolicy, isOwner, ownerEmail,
};
