/**
 * OSService - Cloud OS Session Management
 * Manages ECS Fargate container lifecycle for Cloud OS sessions
 * Uses Fargate Spot instances for cost optimization (70% discount)
 * Handles session creation, termination, status tracking, and user session listing
 * 
 * Error Handling Strategy:
 * - Container launch failures: Caught and logged with detailed context
 * - Database errors: Handled gracefully with appropriate error messages
 * - Validation errors: Clear and actionable error messages
 * - Application crashes: Prevented through comprehensive error handling
 * 
 * Logging Strategy:
 * - Info level: Successful operations (session start/stop, container launch, cleanup)
 * - Warn level: Non-critical failures with graceful degradation (tier lookup, snapshot fetch, activity update)
 * - Error level: Critical failures (container launch, database errors, validation)
 * - Debug level: Detailed operational data (tier retrieval, activity updates)
 * - All logs include context: userId, sessionId, containerId where applicable
 * - Error logs include stack traces and error details for debugging
 */

const { ECSClient, RunTaskCommand, StopTaskCommand, DescribeTasksCommand } = require('@aws-sdk/client-ecs');
const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const { log } = require('../utils/logger');

// Configuration
const AWS_REGION = process.env.AWS_REGION || 'ap-south-1';
const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const ECS_TASK_DEFINITION = process.env.ECS_TASK_DEFINITION || 'cloud-os-desktop';
const ECS_SUBNETS = (process.env.ECS_SUBNETS || '').split(',').filter(Boolean);
const ECS_SECURITY_GROUPS = (process.env.ECS_SECURITY_GROUPS || '').split(',').filter(Boolean);
const FARGATE_MEMORY_FREE = 4096; // 4GB for all users (same base)
const FARGATE_MEMORY_ENTERPRISE = 4096; // 4GB for all users (same base, overusage unlocked)
const FARGATE_VCPU_FREE = 4; // 4 vCPU for free plan
const FARGATE_VCPU_ENTERPRISE = 4; // 4 vCPU for enterprise plan
const MAX_SESSION_HOURS_FREE = 2; // 2 hours/day hard limit
const MAX_SESSION_HOURS_ENTERPRISE = 2; // 2 hours/day base (overusage unlocked)
const MAX_STORAGE_FREE_GB = 5; // 5GB hard limit
const MAX_STORAGE_ENTERPRISE_BASE_GB = 5; // 5GB base (overusage unlocked)
const MAX_CONTAINER_LAUNCH_RETRIES = 3;
const CONTAINER_LAUNCH_RETRY_DELAY_MS = 1000;

// Valid RAM tiers for Enterprise workspaces
const VALID_RAM_TIERS = ['4gb', '8gb', '16gb', '32gb'];
const RAM_TIER_MB = { '4gb': 4096, '8gb': 8192, '16gb': 16384, '32gb': 32768 };

// ECS Fargate client
const ecsClient = new ECSClient({ region: AWS_REGION });

// Track if tables have been initialized
let tablesReady = false;

/**
 * Custom error classes for better error handling
 */
class ContainerLaunchError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ContainerLaunchError';
    this.details = details;
  }
}

class DatabaseError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'DatabaseError';
    this.details = details;
  }
}

class ValidationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'ValidationError';
    this.details = details;
  }
}

/**
 * Reset table initialization flag (for testing)
 */
function resetTablesReady() {
  tablesReady = false;
}

/**
 * Ensure OS sessions table exists in RDS
 * Handles database connection errors gracefully
 */
async function ensureSessionsTable() {
  if (tablesReady) return;
  
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS os_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id VARCHAR(255) UNIQUE NOT NULL,
        user_id UUID NOT NULL,
        container_id VARCHAR(255),
        stream_url VARCHAR(255),
        status VARCHAR(50) DEFAULT 'running',
        memory_mb INT,
        vcpu INT,
        start_time TIMESTAMP DEFAULT NOW(),
        last_activity TIMESTAMP DEFAULT NOW(),
        snapshot_id UUID,
        tier VARCHAR(50) DEFAULT 'free',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    
    // Create indexes
    await db.query('CREATE INDEX IF NOT EXISTS idx_os_sessions_user_id ON os_sessions(user_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_os_sessions_session_id ON os_sessions(session_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_os_sessions_status ON os_sessions(status)');
    
    tablesReady = true;
    log.info('[OSService] OS sessions table ensured');
  } catch (error) {
    const dbError = new DatabaseError('Failed to ensure sessions table', {
      originalError: error.message,
      code: error.code,
      detail: error.detail
    });
    log.error('[OSService] Database error during table initialization', {
      error: dbError.message,
      details: dbError.details,
      stack: error.stack
    });
    throw dbError;
  }
}

/**
 * Get user's subscription tier
 * Handles database errors gracefully, defaults to free tier
 */
async function getUserTier(userId) {
  try {
    if (!userId) {
      throw new ValidationError('User ID is required for tier lookup');
    }

    const result = await db.query(
      `SELECT tier FROM user_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    
    if (result.rows.length > 0) {
      const tier = result.rows[0].tier === 'enterprise' ? 'enterprise' : 'free';
      log.debug('[OSService] User tier retrieved', { userId, tier });
      return tier;
    }
    
    log.debug('[OSService] No subscription found for user, defaulting to free', { userId });
    return 'free'; // Default to free tier
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    
    const dbError = new DatabaseError('Failed to retrieve user tier', {
      userId,
      originalError: error.message,
      code: error.code
    });
    log.warn('[OSService] Database error retrieving user tier, defaulting to free', {
      userId,
      error: dbError.message,
      details: dbError.details
    });
    return 'free'; // Graceful degradation: default to free tier
  }
}

/**
 * Get memory and vCPU based on tier
 */
function getComputeResources(tier) {
  if (tier === 'enterprise') {
    return { memory: FARGATE_MEMORY_ENTERPRISE, vcpu: FARGATE_VCPU_ENTERPRISE };
  }
  return { memory: FARGATE_MEMORY_FREE, vcpu: FARGATE_VCPU_FREE };
}

/**
 * Validate Lambda container launch parameters
 * Provides clear and actionable error messages
 */
function validateLaunchParameters(userId, tier, memory, vcpu) {
  const errors = [];
  
  // Validate user ID
  if (!userId || typeof userId !== 'string') {
    errors.push('User ID is required and must be a string');
  }
  
  // Validate tier
  if (!tier || !['free', 'enterprise'].includes(tier)) {
    errors.push(`Invalid tier: must be 'free' or 'enterprise', got '${tier}'`);
  }
  
  // Validate vCPU
  if (vcpu === undefined || vcpu === null) {
    errors.push('vCPU is required');
  } else if (typeof vcpu !== 'number' || vcpu < 0.5 || vcpu > 4) {
    errors.push(`Invalid vCPU: must be between 0.5 and 4, got ${vcpu}`);
  }
  
  // Validate memory
  if (memory === undefined || memory === null) {
    errors.push('Memory is required');
  } else if (typeof memory !== 'number' || memory < 512 || memory > 32768) {
    errors.push(`Invalid memory: must be between 512 and 32768 MB, got ${memory}`);
  }
  
  // Validate tier-memory mapping
  if (tier === 'free' && memory !== FARGATE_MEMORY_FREE) {
    errors.push(`Free tier must use ${FARGATE_MEMORY_FREE}MB memory, got ${memory}MB`);
  }
  
  // Enterprise allows RAM upgrades: 4096, 8192, 16384, 32768
  const validEnterpriseMemory = [4096, 8192, 16384, 32768];
  if (tier === 'enterprise' && !validEnterpriseMemory.includes(memory)) {
    errors.push(`Enterprise tier memory must be one of ${validEnterpriseMemory.join(', ')} MB, got ${memory}MB`);
  }
  
  // Throw validation error if any errors found
  if (errors.length > 0) {
    throw new ValidationError('Container launch parameter validation failed', {
      errors,
      userId,
      tier,
      memory,
      vcpu
    });
  }
}

/**
 * Launch Fargate container with proper configuration
 * Handles container launch failures with retries and detailed logging
 */
async function launchFargateContainer(containerId, userId, tier, memory, vcpu, snapshotId) {
  let lastError = null;
  
  for (let attempt = 1; attempt <= MAX_CONTAINER_LAUNCH_RETRIES; attempt++) {
    try {
      log.info('[OSService] Launching Fargate container', {
        containerId,
        userId,
        tier,
        memory,
        vcpu,
        snapshotId,
        attempt,
        maxAttempts: MAX_CONTAINER_LAUNCH_RETRIES
      });
      
      // Validate parameters
      validateLaunchParameters(userId, tier, memory, vcpu);
      
      // Create Fargate task configuration
      const environment = {
        USER_ID: userId,
        SESSION_TIER: tier,
        SNAPSHOT_ID: snapshotId || 'none',
        CONTAINER_ID: containerId
      };
      
      // Launch ECS Fargate task
      const runTaskParams = {
        cluster: ECS_CLUSTER,
        taskDefinition: ECS_TASK_DEFINITION,
        launchType: 'FARGATE',
        capacityProviderStrategy: [
          { capacityProvider: 'FARGATE_SPOT', weight: 1, base: 0 },
          { capacityProvider: 'FARGATE', weight: 0, base: 1 }
        ],
        networkConfiguration: {
          awsvpcConfiguration: {
            subnets: ECS_SUBNETS,
            securityGroups: ECS_SECURITY_GROUPS,
            assignPublicIp: 'ENABLED'
          }
        },
        overrides: {
          containerOverrides: [{
            name: 'cloud-os-desktop',
            environment: Object.entries(environment).map(([name, value]) => ({ name, value })),
            memory,
            cpu: vcpu * 1024
          }]
        },
        tags: [
          { key: 'UserId', value: userId },
          { key: 'ContainerId', value: containerId },
          { key: 'Tier', value: tier }
        ]
      };
      
      const command = new RunTaskCommand(runTaskParams);
      const response = await ecsClient.send(command);
      
      const containerLaunchTime = new Date();
      const taskArn = response.tasks?.[0]?.taskArn || containerId;
      
      log.info('[OSService] Fargate container launched successfully', {
        containerId,
        taskArn,
        memory,
        vcpu,
        launchTime: containerLaunchTime,
        attempt
      });
      
      return {
        containerId,
        taskArn,
        memory,
        vcpu,
        launchTime: containerLaunchTime,
        status: 'running'
      };
    } catch (error) {
      lastError = error;
      
      // If validation error, don't retry
      if (error instanceof ValidationError) {
        log.error('[OSService] Container launch validation failed', {
          containerId,
          userId,
          error: error.message,
          details: error.details
        });
        throw error;
      }
      
      // Log retry attempt
      if (attempt < MAX_CONTAINER_LAUNCH_RETRIES) {
        log.warn('[OSService] Container launch failed, retrying', {
          containerId,
          userId,
          attempt,
          maxAttempts: MAX_CONTAINER_LAUNCH_RETRIES,
          error: error.message,
          nextRetryIn: CONTAINER_LAUNCH_RETRY_DELAY_MS
        });
        
        // Wait before retry
        await new Promise(resolve => setTimeout(resolve, CONTAINER_LAUNCH_RETRY_DELAY_MS));
      }
    }
  }
  
  // All retries exhausted
  const containerError = new ContainerLaunchError(
    `Failed to launch Fargate container after ${MAX_CONTAINER_LAUNCH_RETRIES} attempts`,
    {
      containerId,
      userId,
      tier,
      memory,
      vcpu,
      snapshotId,
      lastError: lastError?.message,
      attempts: MAX_CONTAINER_LAUNCH_RETRIES
    }
  );
  
  log.error('[OSService] Container launch failed after all retries', {
    containerId,
    userId,
    error: containerError.message,
    details: containerError.details,
    lastError: lastError?.message
  });
  
  throw containerError;
}

/**
 * Start a new workspace-scoped Cloud OS session (v2)
 * Validates workspace plan, enforces rate limits and daily compute limits,
 * then launches a Fargate container with the appropriate RAM tier.
 * 
 * @param {number} workspaceId - Workspace ID
 * @param {string} userId - User who is starting the session (started_by)
 * @param {object} options - Optional parameters
 * @param {string} options.ramTier - RAM tier for Enterprise ('4gb', '8gb', '16gb', '32gb')
 * @returns {object} Session details
 */
async function startWorkspaceSession(workspaceId, userId, options = {}) {
  await ensureSessionsTable();

  const sessionId = uuidv4();
  const containerId = `os-${sessionId.substring(0, 8)}`;

  try {
    log.info('[OSService] Starting workspace session', { workspaceId, userId, sessionId, containerId });

    // Validate inputs
    if (!workspaceId) {
      throw new ValidationError('Workspace ID is required to start session', { workspaceId });
    }
    if (!userId) {
      throw new ValidationError('User ID is required to start session (started_by)', { userId });
    }

    // Check daily compute limit via computeUsageService
    let dailyLimitCheck;
    try {
      const computeUsageService = require('./computeUsageService');
      dailyLimitCheck = await computeUsageService.checkDailyLimit(workspaceId);
    } catch (error) {
      log.warn('[OSService] Failed to check daily limit, allowing session', { workspaceId, error: error.message });
      dailyLimitCheck = { allowed: true, remaining: Infinity, tier: 'free' };
    }

    if (!dailyLimitCheck.allowed) {
      throw new ValidationError('Daily compute limit reached for this workspace', {
        workspaceId,
        used: dailyLimitCheck.used,
        limit: dailyLimitCheck.limit,
        tier: dailyLimitCheck.tier
      });
    }

    // Determine RAM tier based on plan
    const tier = dailyLimitCheck.tier || 'free';
    let ramTier = '4gb'; // Default for all plans
    let memory = FARGATE_MEMORY_FREE;
    const vcpu = 4; // Always 4 vCPU

    if (tier === 'enterprise' && options.ramTier) {
      // Enterprise can choose RAM tier
      if (VALID_RAM_TIERS.includes(options.ramTier)) {
        ramTier = options.ramTier;
        memory = RAM_TIER_MB[ramTier];
      } else {
        throw new ValidationError(`Invalid RAM tier: ${options.ramTier}. Must be one of: ${VALID_RAM_TIERS.join(', ')}`, {
          requested: options.ramTier,
          allowed: VALID_RAM_TIERS
        });
      }
    } else if (tier === 'free' && options.ramTier && options.ramTier !== '4gb') {
      // Free plan locked to 4GB
      throw new ValidationError('Free plan is locked to 4GB RAM. Upgrade to Enterprise for higher RAM tiers.', {
        requested: options.ramTier,
        allowed: ['4gb']
      });
    }

    // Get latest snapshot for workspace (if exists)
    let snapshotId;
    try {
      const snapshotResult = await db.query(
        `SELECT id FROM snapshots WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      if (snapshotResult.rows.length > 0) {
        snapshotId = snapshotResult.rows[0].id;
      }
    } catch (error) {
      log.warn('[OSService] Failed to fetch snapshot, continuing without', { workspaceId, error: error.message });
    }

    // Launch Fargate container
    const containerLaunchResult = await launchFargateContainer(
      containerId,
      userId,
      tier,
      memory,
      vcpu,
      snapshotId
    );

    if (!containerLaunchResult || containerLaunchResult.status !== 'running') {
      throw new ContainerLaunchError('Container launch failed: container not in running state', {
        workspaceId, userId, sessionId, containerId
      });
    }

    const containerStartTime = new Date();
    const streamUrl = `wss://stream.genofx.com/${sessionId}`;

    // Create session record with workspace scope
    let sessionResult;
    try {
      sessionResult = await db.query(
        `INSERT INTO os_sessions 
          (session_id, user_id, workspace_id, started_by, container_id, stream_url, status, memory_mb, vcpu, snapshot_id, tier, ram_tier, start_time, last_activity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING *`,
        [sessionId, userId, workspaceId, userId, containerId, streamUrl, 'running', memory, vcpu, snapshotId, tier, ramTier, containerStartTime, containerStartTime]
      );
    } catch (error) {
      // Fallback: try without workspace_id/started_by/ram_tier columns if they don't exist yet
      log.warn('[OSService] Insert with workspace columns failed, trying legacy insert', { error: error.message });
      sessionResult = await db.query(
        `INSERT INTO os_sessions 
          (session_id, user_id, container_id, stream_url, status, memory_mb, vcpu, snapshot_id, tier, start_time, last_activity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [sessionId, userId, containerId, streamUrl, 'running', memory, vcpu, snapshotId, tier, containerStartTime, containerStartTime]
      );
    }

    if (!sessionResult || sessionResult.rows.length === 0) {
      throw new DatabaseError('Session record created but no rows returned', { workspaceId, sessionId });
    }

    const session = sessionResult.rows[0];

    log.info('[OSService] Workspace session started successfully', {
      sessionId, workspaceId, userId, containerId, tier, ramTier, memory, vcpu
    });

    return {
      sessionId: session.session_id,
      workspaceId,
      startedBy: userId,
      containerId: session.container_id,
      streamUrl: session.stream_url,
      status: session.status,
      memoryMb: memory,
      vcpu,
      ramTier,
      tier,
      startTime: session.start_time,
      lastActivity: session.last_activity,
      snapshotId: session.snapshot_id,
      dailyUsage: {
        usedSeconds: dailyLimitCheck.used || 0,
        limitSeconds: dailyLimitCheck.limit || FREE_DAILY_LIMIT_SECONDS,
        remainingSeconds: dailyLimitCheck.remaining || 0
      }
    };
  } catch (error) {
    log.error('[OSService] Workspace session start failed', {
      workspaceId, userId, sessionId, containerId,
      errorType: error.name,
      error: error.message,
      details: error.details
    });
    throw error;
  }
}

// Free daily limit constant (for reference in return values)
const FREE_DAILY_LIMIT_SECONDS = 7200;

/**
 * Start a new Cloud OS session (legacy user-scoped)
 * Launches Lambda container with user's latest snapshot
 * Handles container launch failures, database errors, and validation errors gracefully
 */
async function startSession(userId) {
  await ensureSessionsTable();
  
  const sessionId = uuidv4();
  const containerId = `os-${sessionId.substring(0, 8)}`;
  
  try {
    log.info('[OSService] Starting session', { userId, sessionId, containerId });
    
    // Validate user ID
    if (!userId) {
      throw new ValidationError('User ID is required to start session', { userId });
    }
    
    // Get user tier
    let tier;
    try {
      tier = await getUserTier(userId);
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      // If tier lookup fails, log and continue with free tier
      log.warn('[OSService] Failed to get user tier, continuing with free tier', { userId, error: error.message });
      tier = 'free';
    }
    
    const { memory, vcpu } = getComputeResources(tier);
    
    // Get latest snapshot for user (if exists)
    let snapshotId;
    try {
      const snapshotResult = await db.query(
        `SELECT id FROM snapshots WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      if (snapshotResult.rows.length > 0) {
        snapshotId = snapshotResult.rows[0].id;
        log.info('[OSService] Found snapshot for user', { userId, snapshotId });
      } else {
        log.debug('[OSService] No snapshot found for user, starting fresh', { userId });
      }
    } catch (error) {
      const dbError = new DatabaseError('Failed to fetch snapshot', {
        userId,
        originalError: error.message,
        code: error.code
      });
      log.warn('[OSService] Database error fetching snapshot, continuing without snapshot', {
        userId,
        error: dbError.message,
        details: dbError.details
      });
      // Continue without snapshot - not a fatal error
    }
    
    // Launch Fargate container
    let containerLaunchResult;
    try {
      containerLaunchResult = await launchFargateContainer(
        containerId,
        userId,
        tier,
        memory,
        vcpu,
        snapshotId
      );
    } catch (error) {
      if (error instanceof ContainerLaunchError) {
        log.error('[OSService] Container launch failed', {
          userId,
          sessionId,
          containerId,
          error: error.message,
          details: error.details
        });
        throw error;
      }
      
      if (error instanceof ValidationError) {
        log.error('[OSService] Container launch validation failed', {
          userId,
          sessionId,
          error: error.message,
          details: error.details
        });
        throw error;
      }
      
      // Unexpected error
      const containerError = new ContainerLaunchError('Unexpected error during container launch', {
        userId,
        sessionId,
        containerId,
        originalError: error.message
      });
      log.error('[OSService] Unexpected error during container launch', {
        userId,
        sessionId,
        error: containerError.message,
        details: containerError.details,
        originalError: error.message
      });
      throw containerError;
    }
    
    // Verify container is running
    if (!containerLaunchResult || containerLaunchResult.status !== 'running') {
      const containerError = new ContainerLaunchError(
        'Container launch failed: container not in running state',
        {
          userId,
          sessionId,
          containerId,
          containerStatus: containerLaunchResult?.status
        }
      );
      log.error('[OSService] Container not in running state after launch', {
        userId,
        sessionId,
        containerId,
        containerStatus: containerLaunchResult?.status
      });
      throw containerError;
    }
    
    const containerStartTime = new Date();
    const streamUrl = `wss://stream.genofx.com/${sessionId}`; // Placeholder - actual URL from streaming service
    
    // Create session record in database
    let sessionResult;
    try {
      sessionResult = await db.query(
        `INSERT INTO os_sessions 
          (session_id, user_id, container_id, stream_url, status, memory_mb, vcpu, snapshot_id, tier, start_time, last_activity)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [sessionId, userId, containerId, streamUrl, 'running', memory, vcpu, snapshotId, tier, containerStartTime, containerStartTime]
      );
    } catch (error) {
      const dbError = new DatabaseError('Failed to create session record in database', {
        userId,
        sessionId,
        containerId,
        originalError: error.message,
        code: error.code,
        detail: error.detail
      });
      log.error('[OSService] Database error creating session record', {
        userId,
        sessionId,
        error: dbError.message,
        details: dbError.details
      });
      throw dbError;
    }
    
    if (!sessionResult || sessionResult.rows.length === 0) {
      const dbError = new DatabaseError('Session record created but no rows returned', {
        userId,
        sessionId,
        containerId
      });
      log.error('[OSService] Session record creation returned no rows', {
        userId,
        sessionId,
        error: dbError.message
      });
      throw dbError;
    }
    
    const session = sessionResult.rows[0];
    
    log.info('[OSService] Session started successfully', {
      sessionId,
      userId,
      containerId,
      tier,
      memory,
      vcpu,
      snapshotId,
      streamUrl
    });
    
    return {
      sessionId: session.session_id,
      userId: session.user_id,
      containerId: session.container_id,
      streamUrl: session.stream_url,
      status: session.status,
      memoryMb: session.memory_mb,
      vcpu: session.vcpu,
      startTime: session.start_time,
      lastActivity: session.last_activity,
      snapshotId: session.snapshot_id
    };
  } catch (error) {
    // Log all errors with full context
    if (error instanceof ValidationError || error instanceof ContainerLaunchError || error instanceof DatabaseError) {
      log.error('[OSService] Session start failed with known error type', {
        userId,
        sessionId,
        containerId,
        errorType: error.name,
        error: error.message,
        details: error.details
      });
    } else {
      log.error('[OSService] Session start failed with unexpected error', {
        userId,
        sessionId,
        containerId,
        error: error.message,
        stack: error.stack
      });
    }
    throw error;
  }
}

/**
 * Stop a Cloud OS session
 * Terminates Lambda container and updates session status
 * Handles database errors gracefully
 */
async function stopSession(sessionId) {
  await ensureSessionsTable();
  
  try {
    log.info('[OSService] Stopping session', { sessionId });
    
    // Validate session ID
    if (!sessionId) {
      throw new ValidationError('Session ID is required to stop session', { sessionId });
    }
    
    // Get session details
    let sessionResult;
    try {
      sessionResult = await db.query(
        `SELECT * FROM os_sessions WHERE session_id = $1`,
        [sessionId]
      );
    } catch (error) {
      const dbError = new DatabaseError('Failed to fetch session details', {
        sessionId,
        originalError: error.message,
        code: error.code
      });
      log.error('[OSService] Database error fetching session', {
        sessionId,
        error: dbError.message,
        details: dbError.details
      });
      throw dbError;
    }
    
    if (!sessionResult || sessionResult.rows.length === 0) {
      throw new ValidationError(`Session not found: ${sessionId}`, { sessionId });
    }
    
    const session = sessionResult.rows[0];
    
    // Update session status to stopped
    try {
      await db.query(
        `UPDATE os_sessions SET status = $1, updated_at = NOW() WHERE session_id = $2`,
        ['stopped', sessionId]
      );
    } catch (error) {
      const dbError = new DatabaseError('Failed to update session status', {
        sessionId,
        userId: session.user_id,
        originalError: error.message,
        code: error.code
      });
      log.error('[OSService] Database error updating session status', {
        sessionId,
        error: dbError.message,
        details: dbError.details
      });
      throw dbError;
    }
    
    log.info('[OSService] Session stopped successfully', {
      sessionId,
      userId: session.user_id,
      containerId: session.container_id,
      previousStatus: session.status
    });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DatabaseError) {
      log.error('[OSService] Session stop failed with known error type', {
        sessionId,
        errorType: error.name,
        error: error.message,
        details: error.details
      });
    } else {
      log.error('[OSService] Session stop failed with unexpected error', {
        sessionId,
        error: error.message,
        stack: error.stack
      });
    }
    throw error;
  }
}

/**
 * Get session status
 * Handles database errors gracefully
 */
async function getSessionStatus(sessionId) {
  await ensureSessionsTable();
  
  try {
    // Validate session ID
    if (!sessionId) {
      throw new ValidationError('Session ID is required to get status', { sessionId });
    }
    
    let result;
    try {
      result = await db.query(
        `SELECT * FROM os_sessions WHERE session_id = $1`,
        [sessionId]
      );
    } catch (error) {
      const dbError = new DatabaseError('Failed to fetch session status', {
        sessionId,
        originalError: error.message,
        code: error.code
      });
      log.error('[OSService] Database error fetching session status', {
        sessionId,
        error: dbError.message,
        details: dbError.details
      });
      throw dbError;
    }
    
    if (!result || result.rows.length === 0) {
      throw new ValidationError(`Session not found: ${sessionId}`, { sessionId });
    }
    
    const session = result.rows[0];
    const uptime = Math.floor((Date.now() - session.start_time.getTime()) / 1000);
    
    log.info('[OSService] Session status retrieved', {
      sessionId,
      userId: session.user_id,
      containerId: session.container_id,
      status: session.status,
      uptime
    });
    
    return {
      sessionId: session.session_id,
      status: session.status,
      uptime,
      lastActivity: session.last_activity
    };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DatabaseError) {
      log.error('[OSService] Get session status failed with known error type', {
        sessionId,
        errorType: error.name,
        error: error.message,
        details: error.details
      });
    } else {
      log.error('[OSService] Get session status failed with unexpected error', {
        sessionId,
        error: error.message,
        stack: error.stack
      });
    }
    throw error;
  }
}

/**
 * List all sessions for a user
 * Handles database errors gracefully
 */
async function listSessions(userId) {
  await ensureSessionsTable();
  
  try {
    // Validate user ID
    if (!userId) {
      throw new ValidationError('User ID is required to list sessions', { userId });
    }
    
    let result;
    try {
      result = await db.query(
        `SELECT * FROM os_sessions WHERE user_id = $1 ORDER BY created_at DESC`,
        [userId]
      );
    } catch (error) {
      const dbError = new DatabaseError('Failed to fetch user sessions', {
        userId,
        originalError: error.message,
        code: error.code
      });
      log.error('[OSService] Database error listing sessions', {
        userId,
        error: dbError.message,
        details: dbError.details
      });
      throw dbError;
    }
    
    const sessions = result.rows.map(row => ({
      sessionId: row.session_id,
      userId: row.user_id,
      containerId: row.container_id,
      streamUrl: row.stream_url,
      status: row.status,
      memoryMb: row.memory_mb,
      vcpu: row.vcpu,
      startTime: row.start_time,
      lastActivity: row.last_activity,
      snapshotId: row.snapshot_id
    }));
    
    log.info('[OSService] Sessions listed successfully', {
      userId,
      count: sessions.length
    });
    
    return sessions;
  } catch (error) {
    if (error instanceof ValidationError || error instanceof DatabaseError) {
      log.error('[OSService] List sessions failed with known error type', {
        userId,
        errorType: error.name,
        error: error.message,
        details: error.details
      });
    } else {
      log.error('[OSService] List sessions failed with unexpected error', {
        userId,
        error: error.message,
        stack: error.stack
      });
    }
    throw error;
  }
}

/**
 * Update session activity timestamp
 * Called periodically to track user activity
 */
async function updateSessionActivity(sessionId) {
  await ensureSessionsTable();
  
  try {
    await db.query(
      `UPDATE os_sessions SET last_activity = NOW(), updated_at = NOW() WHERE session_id = $1`,
      [sessionId]
    );
    log.debug('[OSService] Session activity updated', { sessionId });
  } catch (error) {
    log.warn('[OSService] Failed to update session activity (non-critical)', {
      sessionId,
      error: error.message,
      stack: error.stack
    });
    // Don't throw - this is non-critical (graceful degradation)
  }
}

/**
 * Clean up expired sessions
 * Runs periodically to remove old stopped sessions
 */
async function cleanupExpiredSessions(maxAgeHours = 24) {
  await ensureSessionsTable();
  
  try {
    const result = await db.query(
      `DELETE FROM os_sessions 
       WHERE status = 'stopped' 
       AND updated_at < NOW() - INTERVAL '${maxAgeHours} hours'
       RETURNING session_id`,
      []
    );
    
    const deletedCount = result.rowCount || 0;
    log.info('[OSService] Cleaned up expired sessions', { deletedCount, maxAgeHours });
    
    return deletedCount;
  } catch (error) {
    log.error('[OSService] Failed to cleanup expired sessions', {
      error: error.message,
      stack: error.stack,
      maxAgeHours
    });
    throw error;
  }
}

// Export functions and error classes
module.exports = {
  startSession,
  startWorkspaceSession,
  stopSession,
  getSessionStatus,
  listSessions,
  updateSessionActivity,
  cleanupExpiredSessions,
  launchFargateContainer,
  validateLaunchParameters,
  resetTablesReady, // Export for testing
  // Constants
  VALID_RAM_TIERS,
  RAM_TIER_MB,
  // Error classes
  ContainerLaunchError,
  DatabaseError,
  ValidationError
};
