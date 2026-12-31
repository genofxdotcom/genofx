/**
 * Database Connection Pool Manager
 * Sprint C: Infrastructure Improvements
 * 
 * Provides optimized connection pooling with automatic retry,
 * connection health checks, and metrics tracking
 * 
 * NOTE: Backend uses PostgreSQL. This is a placeholder for MySQL support.
 * For actual implementation, see existing database/connection.js
 */

import type { Pool, PoolClient } from 'pg';
import pkg from 'pg';
const { Pool: PgPool } = pkg;
import { config } from './environment';

// Pool instance
let pool: Pool | null = null;

// Pool statistics
interface PoolStats {
  activeConnections: number;
  idleConnections: number;
  totalConnections: number;
  queuedRequests: number;
  lastCheckTime: number;
}

// Connection retry configuration
const RETRY_CONFIG = {
  maxRetries: 3,
  retryDelay: 1000, // 1 second
  backoffMultiplier: 2,
};

/**
 * Create PostgreSQL connection pool with optimized settings
 */
export function createPool(): Pool {
  if (pool) {
    return pool;
  }

  console.log('📊 Creating PostgreSQL connection pool...');
  
  pool = new PgPool({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database: config.database.name,
    max: config.database.connectionLimit,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: config.database.acquireTimeout,
    ssl: config.database.ssl ? {
      rejectUnauthorized: true,
    } : false,
  });

  // Event listeners for monitoring
  pool.on('connect', () => {
    if (config.monitoring.logLevel === 'debug') {
      console.log('🔗 New client connected to PostgreSQL');
    }
  });

  pool.on('error', (err: Error) => {
    console.error('💥 Unexpected error on idle client', err);
  });

  console.log('✅ PostgreSQL connection pool created successfully');
  console.log(`   - Max connections: ${config.database.connectionLimit}`);
  console.log(`   - Host: ${config.database.host}:${config.database.port}`);
  console.log(`   - Database: ${config.database.name}`);

  return pool;
}

/**
 * Get existing pool or create new one
 */
export function getPool(): Pool {
  if (!pool) {
    return createPool();
  }
  return pool;
}

/**
 * Execute query with automatic retry on transient failures
 */
export async function executeQuery<T = any>(
  query: string,
  params?: any[],
  retryCount = 0
): Promise<T> {
  try {
    const result = await getPool().query(query, params);
    return result.rows as T;
  } catch (error: any) {
    // Check if error is retryable
    const isRetryable = isTransientError(error);
    
    if (isRetryable && retryCount < RETRY_CONFIG.maxRetries) {
      const delay = RETRY_CONFIG.retryDelay * Math.pow(RETRY_CONFIG.backoffMultiplier, retryCount);
      
      console.warn(`⚠️  Query failed (attempt ${retryCount + 1}/${RETRY_CONFIG.maxRetries}), retrying in ${delay}ms...`);
      console.warn(`   Error: ${error.code} - ${error.message}`);
      
      await new Promise(resolve => setTimeout(resolve, delay));
      return executeQuery<T>(query, params, retryCount + 1);
    }
    
    // Not retryable or max retries exceeded
    console.error('❌ Query execution failed:', error.message);
    throw error;
  }
}

/**
 * Execute query within a transaction with automatic retry
 */
export async function executeTransaction<T = any>(
  callback: (client: PoolClient) => Promise<T>,
  retryCount = 0
): Promise<T> {
  const client = await getPool().connect();
  
  try {
    await client.query('BEGIN');
    
    const result = await callback(client);
    
    await client.query('COMMIT');
    return result;
  } catch (error: any) {
    await client.query('ROLLBACK');
    
    // Check if error is retryable
    const isRetryable = isTransientError(error);
    
    if (isRetryable && retryCount < RETRY_CONFIG.maxRetries) {
      const delay = RETRY_CONFIG.retryDelay * Math.pow(RETRY_CONFIG.backoffMultiplier, retryCount);
      
      console.warn(`⚠️  Transaction failed (attempt ${retryCount + 1}/${RETRY_CONFIG.maxRetries}), retrying in ${delay}ms...`);
      
      client.release();
      await new Promise(resolve => setTimeout(resolve, delay));
      return executeTransaction<T>(callback, retryCount + 1);
    }
    
    console.error('❌ Transaction failed:', error.message);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Check if error is transient and can be retried
 */
function isTransientError(error: any): boolean {
  const transientCodes = [
    'ETIMEDOUT',
    'ECONNRESET',
    'ECONNREFUSED',
    'PROTOCOL_CONNECTION_LOST',
    'ER_LOCK_WAIT_TIMEOUT',
    'ER_LOCK_DEADLOCK',
  ];
  
  return transientCodes.includes(error.code);
}

/**
 * Get pool statistics for monitoring
 */
export function getPoolStats(): PoolStats {
  if (!pool) {
    return {
      activeConnections: 0,
      idleConnections: 0,
      totalConnections: 0,
      queuedRequests: 0,
      lastCheckTime: Date.now(),
    };
  }

  // PostgreSQL pool stats
  return {
    activeConnections: pool.totalCount - pool.idleCount,
    idleConnections: pool.idleCount,
    totalConnections: pool.totalCount,
    queuedRequests: pool.waitingCount,
    lastCheckTime: Date.now(),
  };
}

/**
 * Health check for database connection
 */
export async function checkHealth(): Promise<{ healthy: boolean; latency: number; error?: string }> {
  const startTime = Date.now();
  
  try {
    await executeQuery('SELECT 1 as health_check');
    const latency = Date.now() - startTime;
    
    return {
      healthy: true,
      latency,
    };
  } catch (error: any) {
    return {
      healthy: false,
      latency: Date.now() - startTime,
      error: error.message,
    };
  }
}

/**
 * Gracefully close the connection pool
 */
export async function closePool(): Promise<void> {
  if (pool) {
    console.log('🔌 Closing MySQL connection pool...');
    await pool.end();
    pool = null;
    console.log('✅ MySQL connection pool closed');
  }
}

/**
 * Log pool statistics
 */
export function logPoolStats(): void {
  const stats = getPoolStats();
  console.log('📊 Connection Pool Stats:', {
    active: stats.activeConnections,
    idle: stats.idleConnections,
    total: stats.totalConnections,
    queued: stats.queuedRequests,
  });
}

// Periodic health check (runs every 30 seconds in production)
if (config.isProduction && config.features.enableHealthChecks) {
  setInterval(async () => {
    const health = await checkHealth();
    if (!health.healthy) {
      console.error('⚠️  Database health check failed:', health.error);
    } else if (config.monitoring.logLevel === 'debug') {
      console.log(`✅ Database healthy (latency: ${health.latency}ms)`);
    }
  }, 30000);
}

// Periodic stats logging (runs every 5 minutes in production)
if (config.isProduction && config.features.enableMetrics) {
  setInterval(() => {
    logPoolStats();
  }, 5 * 60 * 1000);
}
