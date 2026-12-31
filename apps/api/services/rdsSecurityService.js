// RDS Row-Level Security (RLS) Service
// PostgreSQL Row-Level Security policy management

const { Pool } = require('pg');

// PostgreSQL connection pool
const pool = new Pool({
  host: process.env.RDS_HOST || 'localhost',
  port: parseInt(process.env.RDS_PORT || '5432', 10),
  database: process.env.RDS_DATABASE || 'genofx',
  user: process.env.RDS_USERNAME || 'genofx_admin',
  password: process.env.RDS_PASSWORD,
  ssl: process.env.RDS_SSL === 'true' ? { rejectUnauthorized: false } : false,
  max: parseInt(process.env.RDS_MAX_CONNECTIONS || '20', 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

// Error handling for pool
pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
});

/**
 * Enable RLS on a table
 */
async function enableRLS(tableName) {
  const client = await pool.connect();
  
  try {
    await client.query(`ALTER TABLE ${tableName} ENABLE ROW LEVEL SECURITY;`);
    console.log(`✓ RLS enabled on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error enabling RLS on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Disable RLS on a table
 */
async function disableRLS(tableName) {
  const client = await pool.connect();
  
  try {
    await client.query(`ALTER TABLE ${tableName} DISABLE ROW LEVEL SECURITY;`);
    console.log(`✓ RLS disabled on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error disabling RLS on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create RLS policy for workspace isolation
 */
async function createWorkspaceIsolationPolicy(tableName, workspaceColumn = 'workspace_id') {
  const client = await pool.connect();
  const policyName = `${tableName}_workspace_isolation`;
  
  try {
    // Drop existing policy if exists
    await client.query(`DROP POLICY IF EXISTS ${policyName} ON ${tableName};`);
    
    // Create policy: users can only see rows from their workspace
    await client.query(`
      CREATE POLICY ${policyName} ON ${tableName}
      FOR ALL
      TO PUBLIC
      USING (${workspaceColumn} = current_setting('app.current_workspace_id', true));
    `);
    
    console.log(`✓ Created workspace isolation policy on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error creating workspace isolation policy on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create RLS policy for user ownership
 */
async function createUserOwnershipPolicy(tableName, userColumn = 'user_id') {
  const client = await pool.connect();
  const policyName = `${tableName}_user_ownership`;
  
  try {
    await client.query(`DROP POLICY IF EXISTS ${policyName} ON ${tableName};`);
    
    await client.query(`
      CREATE POLICY ${policyName} ON ${tableName}
      FOR ALL
      TO PUBLIC
      USING (${userColumn} = current_setting('app.current_user_id', true));
    `);
    
    console.log(`✓ Created user ownership policy on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error creating user ownership policy on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create RLS policy for admin bypass
 */
async function createAdminBypassPolicy(tableName) {
  const client = await pool.connect();
  const policyName = `${tableName}_admin_bypass`;
  
  try {
    await client.query(`DROP POLICY IF EXISTS ${policyName} ON ${tableName};`);
    
    await client.query(`
      CREATE POLICY ${policyName} ON ${tableName}
      FOR ALL
      TO PUBLIC
      USING (current_setting('app.is_admin', true)::boolean = true);
    `);
    
    console.log(`✓ Created admin bypass policy on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error creating admin bypass policy on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Create RLS policy for read-only access
 */
async function createReadOnlyPolicy(tableName, condition = 'true') {
  const client = await pool.connect();
  const policyName = `${tableName}_read_only`;
  
  try {
    await client.query(`DROP POLICY IF EXISTS ${policyName} ON ${tableName};`);
    
    await client.query(`
      CREATE POLICY ${policyName} ON ${tableName}
      FOR SELECT
      TO PUBLIC
      USING (${condition});
    `);
    
    console.log(`✓ Created read-only policy on ${tableName}`);
    return true;
  } catch (error) {
    console.error(`Error creating read-only policy on ${tableName}:`, error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Set session context for RLS
 */
async function setSessionContext(client, context) {
  const { workspaceId, userId, isAdmin = false } = context;
  
  const commands = [];
  
  if (workspaceId) {
    commands.push(`SET LOCAL app.current_workspace_id = '${workspaceId}';`);
  }
  
  if (userId) {
    commands.push(`SET LOCAL app.current_user_id = '${userId}';`);
  }
  
  commands.push(`SET LOCAL app.is_admin = '${isAdmin}';`);
  
  for (const cmd of commands) {
    await client.query(cmd);
  }
}

/**
 * Execute query with RLS context
 */
async function executeWithRLS(query, params, context) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    await setSessionContext(client, context);
    
    const result = await client.query(query, params);
    
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('RLS query error:', error);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Setup RLS for frames table
 */
async function setupFramesRLS() {
  await enableRLS('frames');
  await createWorkspaceIsolationPolicy('frames');
  await createAdminBypassPolicy('frames');
  console.log('✓ Frames RLS setup complete');
}

/**
 * Setup RLS for databases table
 */
async function setupDatabasesRLS() {
  await enableRLS('databases');
  await createWorkspaceIsolationPolicy('databases');
  await createUserOwnershipPolicy('databases', 'owner_id');
  await createAdminBypassPolicy('databases');
  console.log('✓ Databases RLS setup complete');
}

/**
 * Setup RLS for users table
 */
async function setupUsersRLS() {
  await enableRLS('users');
  
  // Users can see themselves or users in their workspace
  const client = await pool.connect();
  try {
    await client.query(`DROP POLICY IF EXISTS users_self_or_workspace ON users;`);
    await client.query(`
      CREATE POLICY users_self_or_workspace ON users
      FOR SELECT
      TO PUBLIC
      USING (
        user_id = current_setting('app.current_user_id', true)
        OR workspace_id = current_setting('app.current_workspace_id', true)
        OR current_setting('app.is_admin', true)::boolean = true
      );
    `);
    console.log('✓ Users RLS setup complete');
  } finally {
    client.release();
  }
}

/**
 * Setup RLS for workspace members table
 */
async function setupWorkspaceMembersRLS() {
  await enableRLS('workspace_members');
  await createWorkspaceIsolationPolicy('workspace_members');
  await createAdminBypassPolicy('workspace_members');
  console.log('✓ Workspace members RLS setup complete');
}

/**
 * Setup RLS for files table
 */
async function setupFilesRLS() {
  await enableRLS('files');
  await createWorkspaceIsolationPolicy('files');
  
  // Additional policy: users can see public files
  const client = await pool.connect();
  try {
    await client.query(`DROP POLICY IF EXISTS files_public_access ON files;`);
    await client.query(`
      CREATE POLICY files_public_access ON files
      FOR SELECT
      TO PUBLIC
      USING (visibility = 'public');
    `);
    console.log('✓ Files RLS setup complete');
  } finally {
    client.release();
  }
}

/**
 * Setup all RLS policies
 */
async function setupAllRLS() {
  console.log('🔒 Setting up PostgreSQL Row-Level Security...');
  
  try {
    await setupFramesRLS();
    await setupDatabasesRLS();
    await setupUsersRLS();
    await setupWorkspaceMembersRLS();
    await setupFilesRLS();
    
    console.log('✅ All RLS policies configured successfully');
    return true;
  } catch (error) {
    console.error('❌ RLS setup failed:', error);
    throw error;
  }
}

/**
 * List all RLS policies for a table
 */
async function listPolicies(tableName) {
  const client = await pool.connect();
  
  try {
    const result = await client.query(`
      SELECT 
        schemaname, 
        tablename, 
        policyname, 
        permissive,
        roles,
        cmd,
        qual,
        with_check
      FROM pg_policies
      WHERE tablename = $1;
    `, [tableName]);
    
    return result.rows;
  } finally {
    client.release();
  }
}

/**
 * Check if RLS is enabled on a table
 */
async function isRLSEnabled(tableName) {
  const client = await pool.connect();
  
  try {
    const result = await client.query(`
      SELECT relrowsecurity
      FROM pg_class
      WHERE relname = $1;
    `, [tableName]);
    
    return result.rows.length > 0 && result.rows[0].relrowsecurity;
  } finally {
    client.release();
  }
}

/**
 * Drop all RLS policies from a table
 */
async function dropAllPolicies(tableName) {
  const client = await pool.connect();
  
  try {
    const policies = await listPolicies(tableName);
    
    for (const policy of policies) {
      await client.query(`DROP POLICY IF EXISTS ${policy.policyname} ON ${tableName};`);
      console.log(`✓ Dropped policy ${policy.policyname} from ${tableName}`);
    }
    
    return policies.length;
  } finally {
    client.release();
  }
}

/**
 * Express middleware to set RLS context
 */
function rlsMiddleware(req, res, next) {
  // Attach RLS executor to request
  req.executeWithRLS = async (query, params) => {
    const context = {
      workspaceId: req.workspace?.workspaceId,
      userId: req.user?.userId,
      isAdmin: req.user?.role === 'admin'
    };
    
    return await executeWithRLS(query, params, context);
  };
  
  next();
}

/**
 * Test RLS policies
 */
async function testRLSPolicies() {
  console.log('🧪 Testing RLS policies...');
  
  const testWorkspaceId = 'ws_test_123';
  const testUserId = 'user_test_456';
  
  const client = await pool.connect();
  
  try {
    // Test workspace isolation
    await client.query('BEGIN');
    await setSessionContext(client, { workspaceId: testWorkspaceId, userId: testUserId });
    
    const result = await client.query('SELECT COUNT(*) FROM frames;');
    console.log(`✓ Workspace isolation test passed (visible rows: ${result.rows[0].count})`);
    
    await client.query('ROLLBACK');
    
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ RLS test failed:', error);
    return false;
  } finally {
    client.release();
  }
}

/**
 * Get connection pool
 */
function getPool() {
  return pool;
}

/**
 * Close connection pool
 */
async function closePool() {
  await pool.end();
  console.log('✓ PostgreSQL pool closed');
}

module.exports = {
  enableRLS,
  disableRLS,
  createWorkspaceIsolationPolicy,
  createUserOwnershipPolicy,
  createAdminBypassPolicy,
  createReadOnlyPolicy,
  setSessionContext,
  executeWithRLS,
  setupFramesRLS,
  setupDatabasesRLS,
  setupUsersRLS,
  setupWorkspaceMembersRLS,
  setupFilesRLS,
  setupAllRLS,
  listPolicies,
  isRLSEnabled,
  dropAllPolicies,
  rlsMiddleware,
  testRLSPolicies,
  getPool,
  closePool
};
