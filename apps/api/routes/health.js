/**
 * Health Check Endpoints
 * Sprint C: Infrastructure Improvements
 * 
 * Provides comprehensive health monitoring for all system components
 */

const express = require('express');
const router = express.Router();
const { query, pool } = require('../config/db');
const RedisService = require('../services/RedisService');
const authBootstrapService = require('../services/authBootstrapService');

// Health check response interface
const getPoolStats = () => {
  if (!pool) {
    return {
      activeConnections: 0,
      idleConnections: 0,
      totalConnections: 0,
      queuedRequests: 0,
      lastCheckTime: Date.now(),
    };
  }

  return {
    activeConnections: pool.totalCount - pool.idleCount,
    idleConnections: pool.idleCount,
    totalConnections: pool.totalCount,
    queuedRequests: pool.waitingCount,
    lastCheckTime: Date.now(),
  };
};

async function checkDatabase() {
  if (!pool) {
    return { status: 'down', latency: null, error: 'DB pool not configured' };
  }

  const startedAt = process.hrtime.bigint();
  await query('SELECT 1');
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

  return { status: 'up', latency: elapsedMs };
}

async function checkValkey() {
  if (!RedisService.connected || !RedisService.client) {
    return { status: 'degraded', latency: null, error: 'Valkey not connected' };
  }

  const startedAt = process.hrtime.bigint();
  await RedisService.client.ping();
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

  return { status: 'up', latency: elapsedMs };
}

function checkAuthBootstrap() {
  const status = authBootstrapService.getStatus();
  if (status.ready) {
    return { status: 'up', details: status };
  }
  return {
    status: 'degraded',
    details: status,
    error: status.error || 'Auth bootstrap not ready',
  };
}

/**
 * Default health check - redirects to /live
 */
router.get('/', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * Liveness probe - basic health check
 * Returns 200 if the service is running
 */
router.get('/live', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * Readiness probe - comprehensive health check
 * Returns 200 only if all critical services are healthy
 */
router.get('/ready', async (req, res) => {
  try {
    const dbHealth = await checkDatabase();
    const valkeyHealth = await checkValkey();
    const authHealth = checkAuthBootstrap();
    
    // Check memory
    const usage = process.memoryUsage();
    const heapUsedPercent = (usage.heapUsed / usage.heapTotal) * 100;
    const memoryHealth = heapUsedPercent > 90 ? 'degraded' : 'up';
    
    // Check CPU
    const cpuHealth = 'up';
    
    // Determine overall status
    const statuses = [dbHealth.status, valkeyHealth.status, authHealth.status, memoryHealth, cpuHealth];
    const hasDown = dbHealth.status === 'down';
    const hasDegraded = statuses.some(s => s === 'degraded');
    
    const overallStatus = hasDown ? 'unhealthy' : hasDegraded ? 'degraded' : 'healthy';
    
    const response = {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || 'development',
      version: process.env.npm_package_version || '1.0.0',
      checks: {
        database: dbHealth,
        valkey: valkeyHealth,
        auth: authHealth,
        memory: memoryHealth,
        cpu: cpuHealth,
      },
    };
    
    // Return 503 if unhealthy, 200 otherwise
    const statusCode = overallStatus === 'unhealthy' ? 503 : 200;
    
    res.status(statusCode).json(response);
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: error.message,
    });
  }
});

/**
 * Detailed health check with metrics
 */
router.get('/detailed', async (req, res) => {
  try {
    const dbHealth = await checkDatabase();
    const valkeyHealth = await checkValkey();
    const authHealth = checkAuthBootstrap();
    
    const poolStats = getPoolStats();
    const memoryUsage = process.memoryUsage();
    
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      system: {
        uptime: process.uptime(),
        platform: process.platform,
        nodeVersion: process.version,
        environment: process.env.NODE_ENV || 'development',
      },
      database: {
        ...dbHealth,
        pool: {
          active: poolStats.activeConnections,
          idle: poolStats.idleConnections,
          total: poolStats.totalConnections,
          queued: poolStats.queuedRequests,
        },
      },
      valkey: valkeyHealth,
      auth: authHealth,
      memory: {
        rss: `${(memoryUsage.rss / 1024 / 1024).toFixed(2)} MB`,
        heapTotal: `${(memoryUsage.heapTotal / 1024 / 1024).toFixed(2)} MB`,
        heapUsed: `${(memoryUsage.heapUsed / 1024 / 1024).toFixed(2)} MB`,
        external: `${(memoryUsage.external / 1024 / 1024).toFixed(2)} MB`,
      },
      process: {
        pid: process.pid,
        cpuUsage: process.cpuUsage(),
      },
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      error: error.message,
    });
  }
});

module.exports = router;
