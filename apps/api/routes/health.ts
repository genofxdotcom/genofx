/**
 * Health Check Endpoints
 * Sprint C: Infrastructure Improvements
 * 
 * Provides comprehensive health monitoring for all system components
 */

import { Router } from 'express';
import type { Request, Response } from 'express-serve-static-core';
import { checkHealth as checkDbHealth, getPoolStats } from '../config/database';
import { config } from '../config/environment';
import { getValkeyClient, checkValkeyHealth as checkValkey } from '../utils/valkeyClient.js';

const router = Router();

// Health check response interface
interface HealthCheckResponse {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  uptime: number;
  environment: string;
  version: string;
  checks: {
    database: ComponentHealth;
    valkey: ComponentHealth;
    memory: ComponentHealth;
    cpu: ComponentHealth;
  };
}

interface ComponentHealth {
  status: 'up' | 'down' | 'degraded';
  latency?: number;
  details?: any;
  error?: string;
}

/**
 * Liveness probe - basic health check
 * Returns 200 if the service is running
 */
router.get('/health/live', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * Readiness probe - comprehensive health check
 * Returns 200 only if all critical services are healthy
 */
router.get('/health/ready', async (req: Request, res: Response) => {
  const startTime = Date.now();
  
  try {
    // Check database
    const dbHealth = await checkDatabaseHealth();
    
    // Check Valkey/Redis
    const valkeyHealth = await checkValkeyHealth();
    
    // Check memory
    const memoryHealth = checkMemoryHealth();
    
    // Check CPU
    const cpuHealth = checkCPUHealth();
    
    // Determine overall status
    const allChecks = [dbHealth, valkeyHealth, memoryHealth, cpuHealth];
    const hasDown = allChecks.some(check => check.status === 'down');
    const hasDegraded = allChecks.some(check => check.status === 'degraded');
    
    const overallStatus = hasDown ? 'unhealthy' : hasDegraded ? 'degraded' : 'healthy';
    
    const response: HealthCheckResponse = {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: config.env,
      version: process.env.npm_package_version || '1.0.0',
      checks: {
        database: dbHealth,
        valkey: valkeyHealth,
        memory: memoryHealth,
        cpu: cpuHealth,
      },
    };
    
    // Return 503 if unhealthy, 200 otherwise
    const statusCode = overallStatus === 'unhealthy' ? 503 : 200;
    
    res.status(statusCode).json(response);
  } catch (error: any) {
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
router.get('/health/detailed', async (req: Request, res: Response) => {
  try {
    const [dbHealth, valkeyHealth] = await Promise.all([
      checkDatabaseHealth(),
      checkValkeyHealth(),
    ]);
    
    const poolStats = getPoolStats();
    const memoryUsage = process.memoryUsage();
    
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      system: {
        uptime: process.uptime(),
        platform: process.platform,
        nodeVersion: process.version,
        environment: config.env,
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
  } catch (error: any) {
    res.status(500).json({
      status: 'error',
      error: error.message,
    });
  }
});

/**
 * Check database health
 */
async function checkDatabaseHealth(): Promise<ComponentHealth> {
  try {
    const health = await checkDbHealth();
    
    if (!health.healthy) {
      return {
        status: 'down',
        error: health.error,
        latency: health.latency,
      };
    }
    
    // Check latency thresholds
    if (health.latency > 1000) {
      return {
        status: 'degraded',
        latency: health.latency,
        details: 'High latency detected',
      };
    }
    
    return {
      status: 'up',
      latency: health.latency,
    };
  } catch (error: any) {
    return {
      status: 'down',
      error: error.message,
    };
  }
}

/**
 * Check Valkey/Redis health
 */
async function checkValkeyHealth(): Promise<ComponentHealth> {
  try {
    const health = await checkValkey();
    
    if (!health.connected) {
      return {
        status: 'down',
        error: health.error || 'Connection failed',
      };
    }
    
    const latency = health.latency || 0;
    
    // Check latency thresholds
    if (latency > 500) {
      return {
        status: 'degraded',
        latency,
        details: 'High latency detected',
      };
    }
    
    return {
      status: 'up',
      latency,
    };
  } catch (error: any) {
    return {
      status: 'down',
      error: error.message,
    };
  }
}

/**
 * Check memory health
 */
function checkMemoryHealth(): ComponentHealth {
  const usage = process.memoryUsage();
  const heapUsedPercent = (usage.heapUsed / usage.heapTotal) * 100;
  
  if (heapUsedPercent > 90) {
    return {
      status: 'degraded',
      details: {
        heapUsedPercent: `${heapUsedPercent.toFixed(2)}%`,
        warning: 'High memory usage',
      },
    };
  }
  
  return {
    status: 'up',
    details: {
      heapUsedPercent: `${heapUsedPercent.toFixed(2)}%`,
    },
  };
}

/**
 * Check CPU health
 */
function checkCPUHealth(): ComponentHealth {
  const usage = process.cpuUsage();
  
  // Simple check - can be enhanced with actual CPU metrics
  return {
    status: 'up',
    details: {
      user: usage.user,
      system: usage.system,
    },
  };
}

export default router;
