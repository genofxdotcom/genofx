/**
 * insightsService.js — GenofX Console insights/audit storage in Cloudflare D1.
 *
 * HARD BOUNDARY: this talks ONLY to the `genofx-insights` D1 database. It stores
 * derived analytics, audit logs, console events and admin annotations — data that
 * does NOT exist in RDS. Operational/business data (users, resources, billing)
 * ALWAYS lives in RDS Postgres and is never duplicated here. The two never overlap.
 *
 * D1 is reached over the Cloudflare HTTP API using CF_API_TOKEN (from the secrets
 * bridge). All failures are swallowed to a logged warning — insights must never
 * break a console request.
 */
const { log } = require('../utils/logger');

const CF_ACCOUNT = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '5b49642f856e69ac463af10e6da43323';
const D1_INSIGHTS_ID = process.env.D1_INSIGHTS_ID || '1bba3937-49f1-4e7c-8c6f-30cc397e8425';

function cfToken() {
  return process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '';
}

async function d1Query(sql, params = []) {
  const token = cfToken();
  if (!token) {
    log.warn('[insights] CF_API_TOKEN not set — insights query skipped');
    return { success: false, result: [] };
  }
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/d1/database/${D1_INSIGHTS_ID}/query`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql, params }),
        signal: AbortSignal.timeout(10000),
      }
    );
    const data = await res.json();
    if (!data.success) {
      log.warn('[insights] D1 query failed', { errors: data.errors });
      return { success: false, result: [] };
    }
    // D1 returns result: [{ results: [...], success, meta }]
    const first = Array.isArray(data.result) ? data.result[0] : null;
    return { success: true, result: first?.results || [], meta: first?.meta };
  } catch (e) {
    log.warn('[insights] D1 request error', { message: e.message });
    return { success: false, result: [] };
  }
}

// ─── Audit log ────────────────────────────────────────────────────────────────
async function logAudit({ actor, action, targetTable, targetId, userKey, detail, ip }) {
  return d1Query(
    `INSERT INTO admin_audit_log (actor, action, target_table, target_id, user_key, detail, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [actor || 'unknown', action, targetTable || null, targetId != null ? String(targetId) : null,
     userKey || null, detail ? (typeof detail === 'string' ? detail : JSON.stringify(detail)) : null, ip || null]
  );
}

async function getAuditForUser(userKey, limit = 50) {
  const r = await d1Query(
    `SELECT * FROM admin_audit_log WHERE user_key = ? ORDER BY created_at DESC LIMIT ?`,
    [String(userKey), limit]
  );
  return r.result;
}

async function getRecentAudit(limit = 100) {
  const r = await d1Query(`SELECT * FROM admin_audit_log ORDER BY created_at DESC LIMIT ?`, [limit]);
  return r.result;
}

// ─── Console events ─────────────────────────────────────────────────────────
async function logEvent({ actor, eventType, entity, entityId, userKey, meta }) {
  return d1Query(
    `INSERT INTO console_events (actor, event_type, entity, entity_id, user_key, meta)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [actor || null, eventType, entity || null, entityId != null ? String(entityId) : null,
     userKey || null, meta ? JSON.stringify(meta) : null]
  );
}

// ─── User activity rollup (derived insight) ─────────────────────────────────
async function upsertRollup(row) {
  return d1Query(
    `INSERT INTO user_activity_rollup
       (user_key, numeric_id, cognito_username, email, total_services, total_builds,
        total_ai_sessions, last_activity_at, activity_score, risk_flags, computed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_key) DO UPDATE SET
       numeric_id=excluded.numeric_id, cognito_username=excluded.cognito_username,
       email=excluded.email, total_services=excluded.total_services,
       total_builds=excluded.total_builds, total_ai_sessions=excluded.total_ai_sessions,
       last_activity_at=excluded.last_activity_at, activity_score=excluded.activity_score,
       risk_flags=excluded.risk_flags, computed_at=datetime('now')`,
    [row.userKey, row.numericId || null, row.cognitoUsername || null, row.email || null,
     row.totalServices || 0, row.totalBuilds || 0, row.totalAiSessions || 0,
     row.lastActivityAt || null, row.activityScore || 0,
     row.riskFlags ? JSON.stringify(row.riskFlags) : null]
  );
}

async function getRollup(userKey) {
  const r = await d1Query(`SELECT * FROM user_activity_rollup WHERE user_key = ?`, [String(userKey)]);
  return r.result[0] || null;
}

// ─── Annotations (console-only notes/tags on a user) ────────────────────────
async function addAnnotation({ userKey, author, note, tag }) {
  return d1Query(
    `INSERT INTO user_annotations (user_key, author, note, tag) VALUES (?, ?, ?, ?)`,
    [String(userKey), author || null, note || null, tag || null]
  );
}

async function getAnnotations(userKey) {
  const r = await d1Query(
    `SELECT * FROM user_annotations WHERE user_key = ? ORDER BY created_at DESC`,
    [String(userKey)]
  );
  return r.result;
}

async function deleteAnnotation(id) {
  return d1Query(`DELETE FROM user_annotations WHERE id = ?`, [id]);
}

module.exports = {
  d1Query,
  logAudit, getAuditForUser, getRecentAudit,
  logEvent,
  upsertRollup, getRollup,
  addAnnotation, getAnnotations, deleteAnnotation,
};
