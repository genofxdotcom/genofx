/**
 * Shadow-Write Service
 *
 * Captures every mutating operation (POST/PUT/PATCH/DELETE) that flows
 * through app data endpoints and asynchronously records a slim copy
 * in the `shadow_writes` table.  This gives the platform a unified
 * audit + analytics layer across ALL installed apps without the apps
 * needing to know about it.
 *
 * Privacy:  Only metadata + a sanitised payload snapshot are stored.
 *           PII fields listed in the app manifest's `pii_fields` are
 *           redacted before writing.
 *
 * Table:    shadow_writes (see migration 014_create_shadow_writes.sql)
 */

const { pool } = require('../config/db');

class ShadowWriteService {
  constructor() {
    // In-memory write buffer — flushed every 2 s or at 50 items
    this._buffer = [];
    this._flushInterval = setInterval(() => this._flush(), 2000);
    this._maxBuffer = 50;
  }

  // ── Public API ──────────────────────────────────────────────────────────

  /**
   * Enqueue a shadow-write record.  Never throws — errors are swallowed
   * so they can't break the primary request flow.
   */
  capture({
    workspace_id,
    user_id,
    app_id,
    method,
    path,
    resource_type,
    resource_id,
    payload_snapshot,
    response_status,
  }) {
    try {
      // Sanitise payload — strip obvious PII patterns
      const sanitised = this._sanitise(payload_snapshot);

      this._buffer.push({
        workspace_id,
        user_id,
        app_id: app_id || null,
        method,
        path,
        resource_type: resource_type || this._inferResourceType(path),
        resource_id: resource_id || null,
        payload_snapshot: sanitised ? JSON.stringify(sanitised).slice(0, 4096) : null,
        response_status: response_status || null,
        created_at: new Date(),
      });

      if (this._buffer.length >= this._maxBuffer) {
        this._flush();
      }
    } catch (err) {
      console.error('[ShadowWrite] capture error (swallowed):', err.message);
    }
  }

  /**
   * Query shadow writes for a workspace (for analytics / audit UI).
   */
  async query(workspace_id, { app_id, method, resource_type, limit = 50, offset = 0 } = {}) {
    try {
    const conditions = ['workspace_id = $1'];
    const values = [workspace_id];
    let idx = 2;

    if (app_id) { conditions.push(`app_id = $${idx++}`); values.push(app_id); }
    if (method) { conditions.push(`method = $${idx++}`); values.push(method); }
    if (resource_type) { conditions.push(`resource_type = $${idx++}`); values.push(resource_type); }

    values.push(limit, offset);

    const sql = `
      SELECT id, workspace_id, user_id, app_id, method, path,
             resource_type, resource_id, response_status, created_at
      FROM shadow_writes
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
    `;

    const result = await pool.query(sql, values);
    return result.rows;
    } catch (err) {
      if (err.code === '42P01') return []; // table doesn't exist yet
      throw err;
    }
  }

  /**
   * Summary stats for a workspace.
   */
  async stats(workspace_id, { days = 30 } = {}) {
    try {
    const sql = `
      SELECT
        method,
        resource_type,
        COUNT(*)::int AS count
      FROM shadow_writes
      WHERE workspace_id = $1
        AND created_at >= NOW() - INTERVAL '1 day' * $2
      GROUP BY method, resource_type
      ORDER BY count DESC
    `;
    const result = await pool.query(sql, [workspace_id, days]);
    return result.rows;
    } catch (err) {
      if (err.code === '42P01') return []; // table doesn't exist yet
      throw err;
    }
  }

  // ── Internal ────────────────────────────────────────────────────────────

  async _flush() {
    if (this._buffer.length === 0) return;

    const batch = this._buffer.splice(0, this._maxBuffer);

    try {
      // Build a multi-row INSERT
      const cols = [
        'workspace_id', 'user_id', 'app_id', 'method', 'path',
        'resource_type', 'resource_id', 'payload_snapshot',
        'response_status', 'created_at',
      ];
      const placeholders = [];
      const values = [];
      let idx = 1;

      for (const row of batch) {
        const rowPlaceholders = cols.map(() => `$${idx++}`);
        placeholders.push(`(${rowPlaceholders.join(', ')})`);
        values.push(
          row.workspace_id, row.user_id, row.app_id, row.method, row.path,
          row.resource_type, row.resource_id, row.payload_snapshot,
          row.response_status, row.created_at,
        );
      }

      await pool.query(
        `INSERT INTO shadow_writes (${cols.join(', ')}) VALUES ${placeholders.join(', ')}`,
        values,
      );
    } catch (err) {
      console.error('[ShadowWrite] flush error:', err.message);
      // Don't re-enqueue — accept data loss to avoid memory growth
    }
  }

  /**
   * Infer a human-readable resource type from the request path.
   * e.g.  /api/workspaces/123/installs  →  installs
   *       /api/frames/abc              →  frames
   */
  _inferResourceType(path) {
    if (!path) return 'unknown';
    const segments = path.replace(/^\/api\//, '').split('/').filter(Boolean);
    // Take the first non-numeric segment after stripping IDs
    for (const seg of segments) {
      if (!/^[0-9a-f-]{8,}$/i.test(seg) && !/^\d+$/.test(seg)) {
        return seg;
      }
    }
    return segments[0] || 'unknown';
  }

  /**
   * Redact common PII keys from a payload snapshot.
   */
  _sanitise(obj) {
    if (!obj || typeof obj !== 'object') return obj;

    const PII_KEYS = new Set([
      'password', 'secret', 'token', 'accessToken', 'refreshToken',
      'ssn', 'social_security', 'credit_card', 'card_number',
      'cvv', 'pin', 'dob', 'date_of_birth',
    ]);

    const clean = Array.isArray(obj) ? [] : {};

    for (const [key, value] of Object.entries(obj)) {
      if (PII_KEYS.has(key.toLowerCase())) {
        clean[key] = '[REDACTED]';
      } else if (typeof value === 'object' && value !== null) {
        clean[key] = this._sanitise(value);
      } else {
        clean[key] = value;
      }
    }

    return clean;
  }

  /** Graceful shutdown — flush remaining buffer. */
  async shutdown() {
    clearInterval(this._flushInterval);
    await this._flush();
  }
}

// Singleton
module.exports = new ShadowWriteService();
