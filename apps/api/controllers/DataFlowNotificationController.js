/**
 * DataFlow Notifications Controller
 * 
 * API endpoints for notification management
 */

const dataFlowNotificationService = require('../services/DataFlowNotificationService');

/**
 * Get user's notifications
 * GET /api/dataflow/notifications?limit=20&offset=0
 */
exports.getNotifications = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { limit = 20, offset = 0 } = req.query;

    const data = await dataFlowNotificationService.getUserNotifications(
      userId,
      parseInt(limit, 10),
      parseInt(offset, 10)
    );

    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

/**
 * Get unread notification count
 * GET /api/dataflow/notifications/unread/count
 */
exports.getUnreadCount = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const count = await dataFlowNotificationService.getUnreadCount(userId);

    res.json({ success: true, data: { unread_count: count } });
  } catch (error) {
    next(error);
  }
};

/**
 * Mark notification as read
 * PATCH /api/dataflow/notifications/:id/read
 */
exports.markAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const notification = await dataFlowNotificationService.markAsRead(userId, id);

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found'
      });
    }

    res.json({ success: true, data: notification });
  } catch (error) {
    next(error);
  }
};

/**
 * Mark all notifications as read
 * PATCH /api/dataflow/notifications/read/all
 */
exports.markAllAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;
    await dataFlowNotificationService.markAllAsRead(userId);

    res.json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete notification
 * DELETE /api/dataflow/notifications/:id
 */
exports.deleteNotification = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const deleted = await dataFlowNotificationService.deleteNotification(userId, id);

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found'
      });
    }

    res.json({ success: true, message: 'Notification deleted' });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete all read notifications
 * DELETE /api/dataflow/notifications/cleanup/read
 */
exports.deleteReadNotifications = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const query = `
      DELETE FROM dataflow_notifications
      WHERE user_id = $1 AND read = true
      RETURNING id;
    `;

    const { pool } = require('../config/db');
    const result = await pool.query(query, [userId]);

    res.json({
      success: true,
      message: `${result.rows.length} read notifications deleted`
    });
  } catch (error) {
    next(error);
  }
};
