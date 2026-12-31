/** Connector Vault Service — RDS PostgreSQL (legacy data store removed) */
const db = require('../config/db');
const crypto = require('crypto');

const ENCRYPTION_KEY = (process.env.CONNECTOR_VAULT_KEY || process.env.SECRET_KEY || 'genofx-vault-key-2025').padEnd(32, '0').slice(0, 32);
const ALGORITHM = 'aes-256-cbc';

function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, Buffer.from(ENCRYPTION_KEY), iv);
  const encrypted = Buffer.concat([cipher.update(String(text)), cipher.final()]);
  return iv.toString('hex') + ':' + encrypted.toString('hex');
}

function decrypt(text) {
  try {
    const [ivHex, encHex] = text.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const encrypted = Buffer.from(encHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, Buffer.from(ENCRYPTION_KEY), iv);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString();
  } catch {
    return text; // not encrypted
  }
}

let tableReady = false;
async function ensureTable() {
  if (tableReady) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS connector_vault (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id VARCHAR(255) NOT NULL,
        user_sub     VARCHAR(255) NOT NULL,
        connector_id VARCHAR(255) NOT NULL,
        credentials  TEXT NOT NULL,
        created_at   TIMESTAMPTZ DEFAULT NOW(),
        updated_at   TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (workspace_id, user_sub, connector_id)
      )
    `);
    await db.query('CREATE INDEX IF NOT EXISTS idx_vault_ws_user ON connector_vault(workspace_id, user_sub)');
    tableReady = true;
  } catch (e) {
    console.error('[ConnectorVault] Table init error:', e.message);
  }
}

exports.storeCredentials = async (workspaceId, userSub, connectorId, credentials) => {
  await ensureTable();
  const encrypted = encrypt(JSON.stringify(credentials));
  await db.query(
    `INSERT INTO connector_vault (workspace_id, user_sub, connector_id, credentials)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (workspace_id, user_sub, connector_id)
     DO UPDATE SET credentials = EXCLUDED.credentials, updated_at = NOW()`,
    [workspaceId, userSub, connectorId, encrypted]
  );
};

exports.getCredentials = async (workspaceId, userSub, connectorId) => {
  await ensureTable();
  const r = await db.query(
    'SELECT credentials FROM connector_vault WHERE workspace_id = $1 AND user_sub = $2 AND connector_id = $3',
    [workspaceId, userSub, connectorId]
  );
  if (!r.rows.length) return null;
  try { return JSON.parse(decrypt(r.rows[0].credentials)); } catch { return null; }
};

exports.listConnectors = async (workspaceId, userSub) => {
  await ensureTable();
  const r = await db.query(
    'SELECT connector_id, updated_at FROM connector_vault WHERE workspace_id = $1 AND user_sub = $2',
    [workspaceId, userSub]
  );
  return r.rows;
};

exports.deleteCredentials = async (workspaceId, userSub, connectorId) => {
  await ensureTable();
  await db.query(
    'DELETE FROM connector_vault WHERE workspace_id = $1 AND user_sub = $2 AND connector_id = $3',
    [workspaceId, userSub, connectorId]
  );
};
