/**
 * Notifications Routes — /api/notifications
 * Simplified: workspace invitations only.
 * Community notifications are at /api/community/notifications
 * Changelog notifications are at /api/changelog/unseen
 */
const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const db = require('../config/db');

/**
 * GET /api/notifications
 * Returns workspace invitations for the current user.
 */
router.get('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    // Only workspace invitations — everything else moved to community/changelog
    const result = await db.query(
      `SELECT n.id, n.type, n.workspace_id, n.status, n.created_at,
              n.invited_by_name, n.workspace_name, n.user_name, n.response_status,
              n.title, n.message
       FROM workspace_notifications n
       WHERE n.user_id = $1
       ORDER BY n.created_at DESC
       LIMIT 50`,
      [userId]
    );
    res.json({ notifications: result.rows });
  } catch (err) {
    // Table may not exist yet — return empty list gracefully
    res.json({ notifications: [] });
  }
});

/**
 * GET /api/notifications/unread-count
 */
router.get('/unread-count', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const result = await db.query(
      `SELECT COUNT(*) as count FROM workspace_notifications WHERE user_id = $1 AND status = 'unread'`,
      [userId]
    );
    res.json({ count: parseInt(result.rows[0]?.count || '0') });
  } catch {
    res.json({ count: 0 });
  }
});

/**
 * PUT /api/notifications/:id/read
 */
router.put('/:id/read', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    await db.query(
      `UPDATE workspace_notifications SET status = 'read' WHERE id = $1 AND user_id = $2`,
      [req.params.id, userId]
    );
    res.json({ success: true });
  } catch { res.json({ success: false }); }
});

/**
 * DELETE /api/notifications/:id
 */
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    await db.query(
      `DELETE FROM workspace_notifications WHERE id = $1 AND user_id = $2`,
      [req.params.id, userId]
    );
    res.json({ success: true });
  } catch { res.json({ success: false }); }
});

/**
 * DELETE /api/notifications/read — clear all read notifications
 */
router.delete('/read', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    await db.query(
      `DELETE FROM workspace_notifications WHERE user_id = $1 AND status = 'read'`,
      [userId]
    );
    res.json({ success: true });
  } catch { res.json({ success: false }); }
});

module.exports = router;
