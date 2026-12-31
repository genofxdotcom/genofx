const { Pool } = require('pg');
const { log } = require('../utils/logger');

// RDS PostgreSQL Pool (enabled when RDS_HOST is set)
let pool = null;

const PG_CONNECTION_STRING = process.env.DATABASE_URL || process.env.RDS_URL || process.env.DB_URL;
const PG_HOST = process.env.RDS_HOST || process.env.DB_HOST;
const PG_USER = process.env.RDS_USER || process.env.RDS_USERNAME || process.env.DB_USER;
const PG_DATABASE = process.env.RDS_DATABASE || process.env.DB_NAME || process.env.DB_DATABASE;
const PG_PASSWORD = process.env.RDS_PASSWORD || process.env.DB_PASSWORD;
const PG_PORT = parseInt(process.env.RDS_PORT || process.env.DB_PORT || '5432', 10);
const PG_SSL_DISABLED = String(process.env.RDS_SSL_DISABLED || process.env.DB_SSL_DISABLED || '').toLowerCase() === 'true';

const hasExplicitRdsCreds = !!(PG_HOST && PG_USER && PG_PASSWORD && PG_DATABASE);
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !PG_CONNECTION_STRING && !PG_HOST) {
    log.error('Production DB misconfiguration: set DATABASE_URL or RDS_HOST with full RDS credentials');
}

if (isProduction && !PG_CONNECTION_STRING && PG_HOST && !hasExplicitRdsCreds) {
    log.error('Production DB misconfiguration: set DATABASE_URL or all RDS_HOST/RDS_USER/RDS_PASSWORD/RDS_DATABASE');
}

if (PG_CONNECTION_STRING || PG_HOST) {
    log.info('Configuring RDS PostgreSQL connection');

    const poolMax = parseInt(process.env.DB_POOL_MAX || process.env.RDS_POOL_MAX || '10', 10);
    const poolConfig = {
        ssl: PG_SSL_DISABLED ? false : { rejectUnauthorized: false },
        max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,  // Reduced from 10000 to 5000
    };

    if (hasExplicitRdsCreds) {
        poolConfig.user = PG_USER;
        poolConfig.host = PG_HOST;
        poolConfig.database = PG_DATABASE;
        poolConfig.password = PG_PASSWORD;
        poolConfig.port = PG_PORT;
    } else if (PG_CONNECTION_STRING) {
        poolConfig.connectionString = PG_CONNECTION_STRING;
    } else {
        poolConfig.user = PG_USER;
        poolConfig.host = PG_HOST;
        poolConfig.database = PG_DATABASE;
        poolConfig.password = PG_PASSWORD;
        poolConfig.port = PG_PORT;
    }

    pool = new Pool(poolConfig);

    pool.on('connect', () => {
        log.info('RDS PostgreSQL connection established');
    });

    pool.on('error', (err) => {
        log.error('Unexpected error on idle RDS client', { error: err.message, stack: err.stack });
    });

    log.info('RDS Pool configured', {
        host: PG_HOST || '(from connection string)',
        database: PG_DATABASE || '(from connection string)',
        user: PG_USER || '(from connection string)',
        port: PG_PORT,
        poolMax: poolConfig.max,
        envSource: hasExplicitRdsCreds
            ? (process.env.RDS_HOST ? 'RDS_*' : 'DB_*')
            : (PG_CONNECTION_STRING
                ? (process.env.DATABASE_URL ? 'DATABASE_URL' : process.env.RDS_URL ? 'RDS_URL' : 'DB_URL')
                : (process.env.RDS_HOST ? 'RDS_*' : 'DB_*'))
    });
} else {
    log.info('RDS not enabled (DATABASE_URL/RDS_URL/DB_URL/RDS_HOST/DB_HOST not set), PostgreSQL pool disabled');
}

// ── database compatibility stub (database has been removed) ──────────────────
// Services that still import { dynamo, TABLE_NAME } from './config/db' will get
// this stub instead of crashing. Each service should be migrated to RDS over time.
const dynamoStub = {
    send: async (command) => {
        const commandName = command?.constructor?.name || 'UnknownCommand';
        console.warn(`[legacy stub] ${commandName} called — database removed, migrate this service to use db.query()`);
        return { Items: [], Count: 0, Item: null, Attributes: {} };
    },
};

// Export database clients
module.exports = {
    // PostgreSQL RDS
    query: (text, params) => {
        if (!pool) {
            throw new Error('PostgreSQL pool not configured. Set DATABASE_URL (preferred) or RDS_HOST/DB_HOST in .env');
        }
        return pool.query(text, params);
    },
    pool,
    isRDSEnabled: () => !!(PG_CONNECTION_STRING || PG_HOST),

    // Legacy stub — prevents crashes in services not yet migrated to db.query()
    dynamo: dynamoStub,
    TABLE_NAME: 'REMOVED_USE_DB_QUERY',
};
