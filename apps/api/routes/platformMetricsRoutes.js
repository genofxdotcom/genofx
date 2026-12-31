const { sendError } = require('../utils/sendError');
/** GET /api/admin/platform-metrics — host load, memory, DB connections and DB latency, last 24h by hour (mounted behind requireAdmin). */
const express = require('express');
const router = express.Router();

router.get('/', async (req, res) => {
  try { res.json(await require('../services/platformMetricsService').last24h()); }
  catch (e) { sendError(res, e, 'platformMetricsRoutes'); }
});

module.exports = router;
