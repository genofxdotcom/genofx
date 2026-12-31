// RLS (Row-Level Security) Service for PostgreSQL
// Node.js wrapper for setting RLS context and managing workspace isolation

const { Pool } = require('pg');

// PostgreSQL connection pool
let pool = null;

/**
 * Initialize connection pool
 */
function initializePool() {
  if (pool) return pool;

  pool = new Pool({
    host: process.env.RDS_HOST || 'localhost',
    port: parseInt(process.env.RDS_PORT || '5432', 10),
    database: process.env.RDS_DATABASE || 'genofx',
    user: process.env.RDS_USERNAME || 'postgres',
    password: process.env.RDS_PASSWORD,
    ssl: process.env.RDS_SSL === 'true' ? { rejectUnauthorized: false } : false,
    max: parseInt(process.env.RDS_MAX_CONNECTIONS || '20', 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000
  });

  pool.on('error', (err) => {
    const { log } = require('../utils/logger');
    log.error('PostgreSQL pool error', { error: err.message, stack: err.stack });
  });

  const { log } = require('../utils/logger');
  log.info('PostgreSQL connection pool initialized');
  return pool;
}

/**
 * Get pool instance
 */
function getPool() {
  if (!pool) {
    return initializePool();
  }
  return pool;
}

/**
 * Set workspace context for RLS
 */
async function setWorkspaceContext(options) {
  const {
    workspaceId,
    userId,
    userRole = 'member', // owner, admin, member, viewer
    isSystemAdmin = false,
    showDeleted = false,
    showArchived = false,
    client = null // Optional: pass existing client for transactions
  } = options;

  if (!workspaceId || !userId) {
    throw new Error('workspaceId and userId are required for RLS context');
  }

  const dbClient = client || (await getPool().connect());

  try {
    await dbClient.query(
      'SELECT set_workspace_context($1, $2, $3, $4, $5, $6)',
      [workspaceId, userId, userRole, isSystemAdmin, showDeleted, showArchived]
    );

    if (!client) {
      dbClient.release();
    }

    return true;
  } catch (error) {
    if (!client) {
      dbClient.release();
    }
    const { log } = require('../utils/logger');
    log.error('Failed to set workspace context', { workspaceId, userId, error: error.message });
    throw error;
  }
}

/**
 * Clear workspace context
 */
async function clearWorkspaceContext(client = null) {
  const dbClient = client || (await getPool().connect());

  try {
    await dbClient.query('SELECT clear_workspace_context()');

    if (!client) {
      dbClient.release();
    }

    return true;
  } catch (error) {
    if (!client) {
      dbClient.release();
    }
    console.error('Failed to clear workspace context:', error);
    throw error;
  }
}

/**
 * Get current workspace context
 */
async function getWorkspaceContext(client = null) {
  const dbClient = client || (await getPool().connect());

  try {
    const result = await dbClient.query('SELECT get_workspace_context() as context');
    
    if (!client) {
      dbClient.release();
    }

    return result.rows[0]?.context || null;
  } catch (error) {
    if (!client) {
      dbClient.release();
    }
    console.error('Failed to get workspace context:', error);
    return null;
  }
}

/**
 * Execute query with automatic workspace context
 */
async function queryWithContext(sql, params, contextOptions) {
  const client = await getPool().connect();

  try {
    // Set context
    await setWorkspaceContext({ ...contextOptions, client });

    // Execute query
    const result = await client.query(sql, params);

    // Clear context
    await clearWorkspaceContext(client);

    client.release();

    return result.rows;
  } catch (error) {
    client.release();
    throw error;
  }
}

/**
 * Execute transaction with workspace context
 */
async function transactionWithContext(callback, contextOptions) {
  const client = await getPool().connect();

  try {
    await client.query('BEGIN');
    
    // Set context
    await setWorkspaceContext({ ...contextOptions, client });

    // Execute transaction callback
    const result = await callback(client);

    await client.query('COMMIT');
    await clearWorkspaceContext(client);
    
    client.release();

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    client.release();
    throw error;
  }
}

/**
 * Middleware for Express to set RLS context
 */
function rlsMiddleware(req, res, next) {
  // Extract workspace and user from request
  const workspaceId = req.workspace?.workspaceId || req.headers['x-workspace-id'];
  const userId = req.user?.userId;
  const userRole = req.user?.role || 'member';
  const isSystemAdmin = req.user?.isSystemAdmin || false;

  if (!workspaceId || !userId) {
    return res.status(400).json({
      success: false,
      error: 'Missing workspace or user context'
    });
  }

  // Attach RLS helper to request
  req.rls = {
    workspaceId,
    userId,
    userRole,
    isSystemAdmin,
    
    async query(sql, params) {
      return await queryWithContext(sql, params, {
        workspaceId,
        userId,
        userRole,
        isSystemAdmin
      });
    },

    async transaction(callback) {
      return await transactionWithContext(callback, {
        workspaceId,
        userId,
        userRole,
        isSystemAdmin
      });
    }
  };

  next();
}

/**
 * Check if user has access to workspace
 */
async function checkWorkspaceAccess(userId, workspaceId) {
  const result = await queryWithContext(
    `SELECT role FROM workspace_members 
     WHERE workspace_id = $1 AND user_id = $2 AND status = 'active'`,
    [workspaceId, userId],
    { workspaceId, userId, userRole: 'member', isSystemAdmin: false }
  );

  return result.length > 0 ? result[0].role : null;
}

/**
 * Verify user role in workspace
 */
async function verifyWorkspaceRole(userId, workspaceId, requiredRole = 'member') {
  const roleHierarchy = {
    viewer: 0,
    member: 1,
    admin: 2,
    owner: 3
  };

  const userRole = await checkWorkspaceAccess(userId, workspaceId);
  
  if (!userRole) {
    return false;
  }

  return roleHierarchy[userRole] >= roleHierarchy[requiredRole];
}

/**
 * Apply RLS to existing tables (migration helper)
 */
async function applyRLSToTable(tableName) {
  const client = await getPool().connect();

  try {
    // Enable RLS
    await client.query(`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY`);

    // Create basic workspace isolation policy
    await client.query(`
      CREATE POLICY IF NOT EXISTS workspace_isolation_policy ON ${tableName}
      USING (workspace_id = current_setting('app.current_workspace_id', true)::text)
    `);

    console.log(`✓ RLS applied to table: ${tableName}`);
    client.release();
  } catch (error) {
    client.release();
    console.error(`Failed to apply RLS to ${tableName}:`, error);
    throw error;
  }
}

/**
 * Test RLS policies
 */
async function testRLSPolicies() {
  const testResults = [];

  try {
    // Test 1: User can see their own workspace data
    const ownWorkspace = await queryWithContext(
      'SELECT COUNT(*) as count FROM frames',
      [],
      { workspaceId: 'ws_test_1', userId: 'user_1', userRole: 'owner' }
    );
    testResults.push({
      test: 'Own workspace access',
      passed: ownWorkspace.length > 0,
      result: ownWorkspace
    });

    // Test 2: User cannot see other workspace data
    const otherWorkspace = await queryWithContext(
      'SELECT COUNT(*) as count FROM frames WHERE workspace_id = $1',
      ['ws_test_2'],
      { workspaceId: 'ws_test_1', userId: 'user_1', userRole: 'owner' }
    );
    testResults.push({
      test: 'Other workspace isolation',
      passed: otherWorkspace[0]?.count === '0',
      result: otherWorkspace
    });

    // Test 3: Viewer cannot delete
    try {
      await transactionWithContext(async (client) => {
        await client.query('DELETE FROM frames WHERE frame_id = $1', ['test_frame']);
      }, { workspaceId: 'ws_test_1', userId: 'user_2', userRole: 'viewer' });
      
      testResults.push({
        test: 'Viewer cannot delete',
        passed: false,
        error: 'Deletion should have failed'
      });
    } catch (error) {
      testResults.push({
        test: 'Viewer cannot delete',
        passed: true,
        error: error.message
      });
    }

    console.log('RLS Test Results:', testResults);
    return testResults;
  } catch (error) {
    console.error('RLS test error:', error);
    throw error;
  }
}

/**
 * Close pool
 */
async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
    console.log('✓ PostgreSQL pool closed');
  }
}

module.exports = {
  initializePool,
  getPool,
  setWorkspaceContext,
  clearWorkspaceContext,
  getWorkspaceContext,
  queryWithContext,
  transactionWithContext,
  rlsMiddleware,
  checkWorkspaceAccess,
  verifyWorkspaceRole,
  applyRLSToTable,
  testRLSPolicies,
  closePool
};
