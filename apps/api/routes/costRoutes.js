const { sendError } = require('../utils/sendError');
/**
 * Cost Management Routes
 * GET /api/cost/breakdown   — full cost breakdown by service
 * GET /api/cost/limits      — current plan limits
 * GET /api/cost/usage       — raw usage per service
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getCostBreakdown } = require('../services/costManagementService');
const { log } = require('../utils/logger');

router.get('/breakdown', requireAuth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.sub;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const data = await getCostBreakdown(userId);
    res.json(data);
  } catch (e) {
    log.error('[costRoutes] breakdown failed', { error: e.message });
    sendError(res, e, 'costRoutes');
  }
});

module.exports = router;
