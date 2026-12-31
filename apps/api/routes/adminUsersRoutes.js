const { sendError } = require('../utils/sendError');
/**
 * Admin Users Routes
 * 
 * Endpoints for managing users from the CMS admin panel.
 * All routes are protected by adminAuth middleware (applied at mount level in server.js).
 */

const express = require('express');
const router = express.Router();
const db = require('../config/db');

/**
 * GET /api/admin/users
 * List users with search, filters, and pagination
 */
router.get('/', async (req, res) => {
  try {
    const {
      search = '',
      role = 'all',
      status = 'all',
      page = 1,
      limit = 20,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (pageNum - 1) * limitNum;

    // Build WHERE conditions
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (search) {
      const searchPattern = `%${search}%`;
      conditions.push(`(u.full_name ILIKE $${paramIndex} OR u.email ILIKE $${paramIndex} OR u.username ILIKE $${paramIndex})`);
      params.push(searchPattern);
      paramIndex++;
    }

    if (role !== 'all') {
      conditions.push(`u.role = $${paramIndex}`);
      params.push(role);
      paramIndex++;
    }

    if (status === 'banned') {
      conditions.push(`u.is_banned = TRUE`);
    } else if (status === 'suspended') {
      conditions.push(`u.is_suspended = TRUE`);
    } else if (status === 'active') {
      conditions.push(`(u.is_banned IS NOT TRUE AND u.is_suspended IS NOT TRUE)`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    // Count query
    const countQuery = `SELECT COUNT(*) as total FROM users u ${whereClause}`;
    const countResult = await db.query(countQuery, params);
    const total = parseInt(countResult.rows[0].total, 10);

    // Data query
    const dataQuery = `
      SELECT
        u.id,
        u.full_name,
        u.email,
        u.username,
        u.avatar_url,
        'free' as plan,
        'active' as status,
        u.created_at
      FROM users u
      ${whereClause}
      ORDER BY u.created_at DESC
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;

    const dataParams = [...params, limitNum, offset];
    const dataResult = await db.query(dataQuery, dataParams);

    res.json({
      data: dataResult.rows,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    });
  } catch (error) {
    console.error('[AdminUsers] List error:', error.message);
    res.status(500).json({ error: 'Failed to fetch users', detail: error.message });
  }
});

/**
 * GET /api/admin/users/:id  (also /:id/detail — the CMS calls the /detail variant)
 * Get single user detail
 */
router.get(['/:id', '/:id/detail'], async (req, res) => {
  try {
    const { id } = req.params;
    const numericId = parseInt(id, 10);

    // Get user profile — defensive: don't reference columns that may not exist
    let userResult;
    try {
      userResult = await db.query(`SELECT * FROM users WHERE id = $1`, [numericId || id]);
    } catch (e) {
      // Fallback: try as text match on cognito_username
      userResult = await db.query(`SELECT * FROM users WHERE cognito_username = $1`, [String(id)]);
    }

    if (!userResult.rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];
    // Compute status safely
    user.status = user.is_banned ? 'banned' : user.is_suspended ? 'suspended' : 'active';

    // Get login history (last 10)
    let loginHistory = [];
    try {
      const loginResult = await db.query(`
        SELECT id, created_at, last_used_at, user_agent, ip_address
        FROM auth_sessions
        WHERE user_sub = $1
        ORDER BY created_at DESC
        LIMIT 10
      `, [user.cognito_username || String(user.id)]);
      loginHistory = loginResult.rows;
    } catch (e) {
      // Table may not exist
    }

    // Get workspace memberships
    let workspaces = [];
    try {
      const wsResult = await db.query(`
        SELECT wm.workspace_id, wm.role, w.name as workspace_name
        FROM workspace_members wm
        LEFT JOIN workspaces w ON w.id = wm.workspace_id
        WHERE wm.user_id = $1
      `, [user.cognito_username || String(user.id)]);
      workspaces = wsResult.rows;
    } catch (e) {
      // Table may not exist
    }

    // Community is discontinued — return zeros
    const communityStats = { post_count: 0, follower_count: 0, following_count: 0 };

    // Remove sensitive fields
    delete user.password_hash;
    delete user.two_factor_secret;
    delete user.two_factor_temp_secret;
    delete user.two_factor_backup_codes;
    delete user.email_verification_code;
    delete user.password_reset_code;

    res.json({
      user,
      loginHistory,
      workspaces,
      communityStats,
    });
  } catch (error) {
    console.error('[AdminUsers] Detail error:', error.message);
    res.status(500).json({ error: 'Failed to fetch user details' });
  }
});

/**
 * PUT /api/admin/users/:id
 * Update user fields (role, full_name, email, etc.)
 */
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const allowedFields = ['role', 'full_name', 'email', 'username', 'handle', 'avatar_url'];
    const updates = [];
    const params = [];
    let paramIndex = 1;

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = $${paramIndex}`);
        params.push(req.body[field]);
        paramIndex++;
      }
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    params.push(id);

    const result = await db.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING id, full_name, email, username, handle, role`,
      params
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: result.rows[0], message: 'User updated' });
  } catch (error) {
    console.error('[AdminUsers] Update error:', error.message);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

/**
 * POST /api/admin/users/:id/ban
 * Ban a user
 */
router.post('/:id/ban', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `UPDATE users SET is_banned = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, full_name, email`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ message: 'User banned', user: result.rows[0] });
  } catch (error) {
    console.error('[AdminUsers] Ban error:', error.message);
    res.status(500).json({ error: 'Failed to ban user' });
  }
});

/**
 * POST /api/admin/users/:id/unban
 * Unban a user
 */
router.post('/:id/unban', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `UPDATE users SET is_banned = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, full_name, email`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ message: 'User unbanned', user: result.rows[0] });
  } catch (error) {
    console.error('[AdminUsers] Unban error:', error.message);
    res.status(500).json({ error: 'Failed to unban user' });
  }
});

/**
 * DELETE /api/admin/users/:id
 * Soft delete a user
 */
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `UPDATE users SET is_deleted = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, full_name, email`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ message: 'User deleted (soft)', user: result.rows[0] });
  } catch (error) {
    console.error('[AdminUsers] Delete error:', error.message);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// ─── User Detail (per-user resource counts) ───────────────────────────────────
router.get('/:id/detail', async (req, res) => {
  try {
    const userId = req.params.id;
    const [user, functions, sites, hosting, storage, dbRecord, ai_projects] = await Promise.all([
      db.query(`SELECT id, email, username, full_name, credit_balance_cents, plan, is_advertiser, last_login_at, created_at FROM users WHERE id::text = $1`, [userId]),
      db.query(`SELECT COUNT(*) as cnt FROM user_functions WHERE user_id = $1 AND status != 'deleted'`, [userId]),
      db.query(`SELECT COUNT(*) as cnt FROM user_sites WHERE user_id = $1 AND status != 'deleted'`, [userId]),
      db.query(`SELECT COUNT(*) as cnt FROM hosting_apps WHERE user_id = $1 AND status != 'deleted'`, [userId]),
      db.query(`SELECT COALESCE(SUM(used_bytes), 0) as total FROM user_storage_snapshots WHERE user_id = $1`, [userId]),
      Promise.resolve({ rows: [{ cnt: 0 }] }),
      db.query(`SELECT COUNT(*) as cnt FROM ai_projects WHERE user_id = $1 AND status != 'deleted'`, [userId]),
    ]);
    if (!user.rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json({
      user: user.rows[0],
      resources: {
        functions: parseInt(functions.rows[0].cnt, 10),
        sites: parseInt(sites.rows[0].cnt, 10),
        hosting: parseInt(hosting.rows[0].cnt, 10),
        storageBytes: parseInt(storage.rows[0].total, 10),
        databases: parseInt(dbRecord.rows[0].cnt, 10),
        ai_projects: parseInt(ai_projects.rows[0].cnt, 10),
      }
    });
  } catch (e) {
    sendError(res, e, 'adminUsersRoutes');
  }
});

/**
 * POST /api/admin/users/bulk
 * Bulk operations (ban, delete)
 */
router.post('/bulk', async (req, res) => {
  try {
    const { action, userIds } = req.body;

    if (!action || !Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ error: 'action and userIds[] are required' });
    }

    if (!['ban', 'delete'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action. Must be "ban" or "delete"' });
    }

    let query;
    if (action === 'ban') {
      query = `UPDATE users SET is_banned = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1) RETURNING id`;
    } else {
      query = `UPDATE users SET is_deleted = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1) RETURNING id`;
    }

    const result = await db.query(query, [userIds]);

    res.json({
      message: `Bulk ${action} completed`,
      affected: result.rows.length,
      ids: result.rows.map(r => r.id),
    });
  } catch (error) {
    console.error('[AdminUsers] Bulk error:', error.message);
    res.status(500).json({ error: 'Failed to perform bulk action' });
  }
});

module.exports = router;
