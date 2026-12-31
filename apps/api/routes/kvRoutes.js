/**
 * KV service: key-value namespaces for Workers and functions (and the dashboard).
 *
 * Storage: Postgres tables kv_namespaces and kv_entries (a value is text, up to 25 MiB; a key up to 512 bytes).
 * Access: the owner's session, or a function's service token (scope function_bindings) through its binding.
 * Metering: reads and writes are charged as database row reads and writes (the same price list).
 *
 * Routes (all under /api/kv):
 *   GET    /namespaces                         list the account's namespaces
 *   POST   /namespaces            {title}      create one
 *   DELETE /namespaces/:id                     delete one and its keys
 *   GET    /namespaces/:id/keys?prefix&limit&cursor
 *   GET    /namespaces/:id/values/*         the value (its own content type); 404 when missing or expired
 *   PUT    /namespaces/:id/values/*?expirationTtl=seconds|expiration=unix   body: the value
 *   DELETE /namespaces/:id/values/*
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { log } = require('../utils/logger');
const { sendError } = require('../utils/sendError');

const MAX_VALUE_BYTES = 25 * 1024 * 1024;
const MAX_KEY_BYTES = 512;
const MAX_NAMESPACES = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// created in order: kv_entries references kv_namespaces
const KV_SCHEMA = db.query(`CREATE TABLE IF NOT EXISTS kv_namespaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, title))`).catch((e) => log.warn('[kv] namespaces table', { error: e.message }))
  .then(() => db.query(`CREATE TABLE IF NOT EXISTS kv_entries (
  namespace_id UUID NOT NULL REFERENCES kv_namespaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'text/plain; charset=utf-8',
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (namespace_id, key))`))
  .then(() => db.query(`CREATE INDEX IF NOT EXISTS kv_entries_expiry ON kv_entries (expires_at) WHERE expires_at IS NOT NULL`))
  .catch((e) => log.warn('[kv] schema', { error: e.message }));

const userOf = (req) => String(req.user.sub || req.user.id);

/** The namespace, when it belongs to the caller; otherwise null. Malformed ids are null (never a database error). */
async function ownNamespace(req, id) {
  if (!UUID.test(String(id))) return null;
  const r = await db.query('SELECT id, title FROM kv_namespaces WHERE id = $1 AND user_id = $2', [id, userOf(req)]);
  return r.rows[0] || null;
}

function meter(userId, meterName, units) {
  if (!units) return;
  require('../services/creditService').meterAndCharge(userId, meterName, units, { service: 'kv' }).catch(() => {});
}

// ─── namespaces ──────────────────────────────────────────────
router.get('/namespaces', requireAuth, async (req, res) => {
  try {
    const r = await db.query(
      `SELECT n.id, n.title, n.created_at,
              (SELECT COUNT(*)::int FROM kv_entries e WHERE e.namespace_id = n.id AND (e.expires_at IS NULL OR e.expires_at > NOW())) AS key_count
         FROM kv_namespaces n WHERE n.user_id = $1 ORDER BY n.created_at`, [userOf(req)]);
    res.json({ namespaces: r.rows });
  } catch (e) { sendError(res, e, 'kv list'); }
});

router.post('/namespaces', requireAuth, async (req, res) => {
  const title = String((req.body && req.body.title) || '').trim();
  if (!title || title.length > 80) return res.status(400).json({ error: 'A namespace needs a title of 1 to 80 characters.' });
  try {
    const count = await db.query('SELECT COUNT(*)::int AS n FROM kv_namespaces WHERE user_id = $1', [userOf(req)]);
    if (count.rows[0].n >= MAX_NAMESPACES) return res.status(409).json({ error: `An account can have ${MAX_NAMESPACES} namespaces at most.` });
    const r = await db.query(
      `INSERT INTO kv_namespaces (user_id, title) VALUES ($1, $2)
       ON CONFLICT (user_id, title) DO UPDATE SET title = EXCLUDED.title RETURNING id, title, created_at`, [userOf(req), title]);
    res.status(201).json({ namespace: r.rows[0] });
  } catch (e) { sendError(res, e, 'kv create'); }
});

router.delete('/namespaces/:id', requireAuth, async (req, res) => {
  try {
    const ns = await ownNamespace(req, req.params.id);
    if (!ns) return res.status(404).json({ error: 'Namespace not found' });
    await db.query('DELETE FROM kv_namespaces WHERE id = $1', [ns.id]);
    res.json({ deleted: true });
  } catch (e) { sendError(res, e, 'kv delete namespace'); }
});

// ─── keys ────────────────────────────────────────────────────
router.get('/namespaces/:id/keys', requireAuth, async (req, res) => {
  try {
    const ns = await ownNamespace(req, req.params.id);
    if (!ns) return res.status(404).json({ error: 'Namespace not found' });
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 1000);
    const prefix = String(req.query.prefix || '');
    const cursor = String(req.query.cursor || '');
    const r = await db.query(
      `SELECT key, expires_at, updated_at FROM kv_entries
        WHERE namespace_id = $1 AND key LIKE $2 ESCAPE '\\' AND key > $3 AND (expires_at IS NULL OR expires_at > NOW())
        ORDER BY key LIMIT $4`,
      [ns.id, prefix.replace(/[\\%_]/g, (c) => '\\' + c) + '%', cursor, limit + 1]);
    const page = r.rows.slice(0, limit);
    meter(userOf(req), 'db_rows_read', page.length);
    res.json({
      keys: page.map((x) => ({ name: x.key, expiration: x.expires_at ? Math.floor(new Date(x.expires_at).getTime() / 1000) : null })),
      list_complete: r.rows.length <= limit,
      cursor: r.rows.length > limit ? page[page.length - 1].key : null,
    });
  } catch (e) { sendError(res, e, 'kv keys'); }
});

router.get('/namespaces/:id/values/*', requireAuth, async (req, res) => {
  try {
    const ns = await ownNamespace(req, req.params.id);
    if (!ns) return res.status(404).json({ error: 'Namespace not found' });
    const r = await db.query(
      `SELECT value, content_type FROM kv_entries WHERE namespace_id = $1 AND key = $2 AND (expires_at IS NULL OR expires_at > NOW())`,
      [ns.id, req.params[0]]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Key not found' });
    meter(userOf(req), 'db_rows_read', 1);
    res.set('Content-Type', r.rows[0].content_type).send(r.rows[0].value);
  } catch (e) { sendError(res, e, 'kv get'); }
});

// the body is the value: JSON (already parsed by the app) or any other type as raw text
router.put('/namespaces/:id/values/*', requireAuth, express.text({ type: () => true, limit: MAX_VALUE_BYTES }), async (req, res) => {
  const key = String(req.params[0] || '');
  if (!key || Buffer.byteLength(key, 'utf8') > MAX_KEY_BYTES) return res.status(400).json({ error: `A key is 1 to ${MAX_KEY_BYTES} bytes.` });
  try {
    const ns = await ownNamespace(req, req.params.id);
    if (!ns) return res.status(404).json({ error: 'Namespace not found' });
    let value; let contentType;
    if (req.body !== undefined && req.body !== null && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      value = JSON.stringify(req.body); contentType = 'application/json';
    } else {
      value = typeof req.body === 'string' ? req.body : ''; contentType = req.headers['content-type'] || 'text/plain; charset=utf-8';
    }
    if (Buffer.byteLength(value, 'utf8') > MAX_VALUE_BYTES) return res.status(413).json({ error: 'A value is 25 MiB at most.' });
    let expiresAt = null;
    if (req.query.expirationTtl) {
      const ttl = parseInt(req.query.expirationTtl, 10);
      if (!(ttl >= 60)) return res.status(400).json({ error: 'expirationTtl must be at least 60 seconds.' });
      expiresAt = new Date(Date.now() + ttl * 1000);
    } else if (req.query.expiration) {
      const at = parseInt(req.query.expiration, 10);
      if (!(at * 1000 > Date.now() + 60000)) return res.status(400).json({ error: 'expiration must be a time at least a minute in the future.' });
      expiresAt = new Date(at * 1000);
    }
    await db.query(
      `INSERT INTO kv_entries (namespace_id, key, value, content_type, expires_at, updated_at) VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (namespace_id, key) DO UPDATE SET value = EXCLUDED.value, content_type = EXCLUDED.content_type,
         expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
      [ns.id, key, value, String(contentType).slice(0, 200), expiresAt]);
    meter(userOf(req), 'db_rows_written', 1);
    res.json({ ok: true, key, expiration: expiresAt ? Math.floor(expiresAt.getTime() / 1000) : null });
  } catch (e) { sendError(res, e, 'kv put'); }
});

router.delete('/namespaces/:id/values/*', requireAuth, async (req, res) => {
  try {
    const ns = await ownNamespace(req, req.params.id);
    if (!ns) return res.status(404).json({ error: 'Namespace not found' });
    await db.query('DELETE FROM kv_entries WHERE namespace_id = $1 AND key = $2', [ns.id, req.params[0]]);
    meter(userOf(req), 'db_rows_written', 1);
    res.json({ ok: true });
  } catch (e) { sendError(res, e, 'kv delete'); }
});

// expired entries are removed in the background (reads already ignore them)
setInterval(() => { db.query('DELETE FROM kv_entries WHERE expires_at IS NOT NULL AND expires_at < NOW() - INTERVAL \'1 hour\'').catch(() => {}); }, 15 * 60 * 1000).unref();

module.exports = router;
