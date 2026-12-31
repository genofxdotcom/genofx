/**
 * Database Connection Pool
 * 
 * Exports the PostgreSQL connection pool for use across the application
 */

const { pool } = require('./db');

if (!pool) {
  console.warn('PostgreSQL pool not initialized. Continuing in degraded mode because RDS_HOST is not set.');
}

module.exports = pool;
