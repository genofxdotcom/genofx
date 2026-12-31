/**
 * Enhanced database configuration — RDS PostgreSQL only
 * External NoSQL dependencies have been removed.
 */
const { Pool } = require('pg');
const { log } = require('../utils/logger');

let pool = null;

if (process.env.RDS_HOST) {
  log.info('Configuring RDS PostgreSQL connection (enhanced)');
  pool = new Pool({
    user:     process.env.RDS_USER,
    host:     process.env.RDS_HOST,
    database: process.env.RDS_DATABASE,
    password: process.env.RDS_PASSWORD,
    port:     5432,
    ssl:      { rejectUnauthorized: false },
    max: 20, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000,
  });
  pool.on('connect', () => log.info('RDS enhanced pool — connection established'));
  pool.on('error', err => log.error('RDS enhanced pool error', { error: err.message }));
}

const query = (text, params) => {
  if (!pool) throw new Error('PostgreSQL pool not configured. Set RDS_HOST in .env');
  return pool.query(text, params);
};

const transaction = async (callback) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const checkDatabaseHealth = async () => {
  try {
    const start = Date.now();
    await query('SELECT 1');
    return { healthy: true, latencyMs: Date.now() - start };
  } catch (error) {
    return { healthy: false, error: error.message };
  }
};

const gracefulShutdown = async () => {
  if (pool) { await pool.end(); log.info('RDS enhanced pool closed'); }
};

module.exports = { pool, query, transaction, checkDatabaseHealth, gracefulShutdown, isRDSEnabled: () => !!process.env.RDS_HOST };
