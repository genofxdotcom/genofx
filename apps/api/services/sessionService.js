/** Session Service — RDS PostgreSQL (legacy data store removed) */
const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');

let tablesReady = false;
async function ensureTables() {
  if (tablesReady) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id  VARCHAR(255) UNIQUE NOT NULL,
        sub         VARCHAR(255) NOT NULL,
        ip          VARCHAR(100),
        user_agent  TEXT,
        device      VARCHAR(100),
        browser     VARCHAR(100),
        os          VARCHAR(100),
        location    VARCHAR(255),
        last_active BIGINT,
        created_at  BIGINT,
        expires_at  BIGINT
      )
    `);
    await db.query('CREATE INDEX IF NOT EXISTS idx_sessions_sub ON sessions(sub)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_sessions_sid ON sessions(session_id)');
    tablesReady = true;
  } catch (e) {
    console.error('[SessionService] Table init error:', e.message);
  }
}

exports.createSession = async (sub, sessionData = {}) => {
  await ensureTables();
  const sessionId = uuidv4();
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 30 * 24 * 60 * 60;
  await db.query(
    `INSERT INTO sessions
       (session_id, sub, ip, user_agent, device, browser, os, location, last_active, created_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (session_id) DO NOTHING`,
    [
      sessionId, sub,
      sessionData.ip        || 'unknown',
      sessionData.userAgent || 'unknown',
      sessionData.device    || 'unknown',
      sessionData.browser   || 'unknown',
      sessionData.os        || 'unknown',
      sessionData.location  || 'unknown',
      now, now, expiresAt,
    ]
  );
  return { sessionId, sub, ip: sessionData.ip, createdAt: now, expiresAt };
};

exports.getSessionsBySub = async (sub) => {
  await ensureTables();
  const r = await db.query(
    'SELECT * FROM sessions WHERE sub = $1 AND expires_at > $2 ORDER BY created_at DESC',
    [sub, Math.floor(Date.now() / 1000)]
  );
  return r.rows;
};

exports.revokeSession = async (sub, sessionId) => {
  await ensureTables();
  await db.query('DELETE FROM sessions WHERE sub = $1 AND session_id = $2', [sub, sessionId]);
};

exports.revokeAllSessions = async (sub) => {
  await ensureTables();
  await db.query('DELETE FROM sessions WHERE sub = $1', [sub]);
};

exports.updateSessionActivity = async (sub, sessionId) => {
  await ensureTables();
  const now = Math.floor(Date.now() / 1000);
  await db.query(
    'UPDATE sessions SET last_active = $1 WHERE sub = $2 AND session_id = $3',
    [now, sub, sessionId]
  );
};

exports.cleanExpiredSessions = async () => {
  await ensureTables();
  const r = await db.query(
    'DELETE FROM sessions WHERE expires_at < $1 RETURNING session_id',
    [Math.floor(Date.now() / 1000)]
  );
  return r.rowCount;
};
