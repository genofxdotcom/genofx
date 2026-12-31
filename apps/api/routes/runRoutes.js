const { sendError } = require('../utils/sendError');
/**
 * GenofX Run — On-demand code execution
 * 
 * POST /api/run/execute  — Execute code and return output
 * GET  /api/run/history  — Get execution history
 * GET  /api/run/:id      — Get execution result
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

// Execute code
router.post('/execute', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { code, runtime, stdin } = req.body;

  if (!code) return res.status(400).json({ error: 'code is required' });

  // Check compute meter
  const check = await meter.checkLimit(userId, 'compute', 1);
  if (!check.allowed) {
    return res.status(402).json({ error: 'You have used the free compute allowance and have no credits. Add credits to keep running code.', code: 'free_limit_no_credits', usage: check });
  }

  const execId = require('uuid').v4();

  try {
    // Create execution record
    await db.query(
      `INSERT INTO run_executions (id, user_id, runtime, code, stdin, status)
       VALUES ($1,$2,$3,$4,$5,'running')`,
      [execId, userId, runtime || 'javascript', code, stdin || null]
    );

    // Execute via CF Workers
    const cfWorkers = require('../services/cfWorkersService');
    const result = await cfWorkers.executeOnce(userId, code, runtime || 'javascript', stdin || '');

    await db.query(
      `UPDATE run_executions SET status='completed', output=$2, duration_ms=$3, exit_code=$4, completed_at=NOW()
       WHERE id=$1`,
      [execId, result.output, result.duration_ms, result.exit_code]
    );

    await require('../services/creditService').meterAndCharge(userId, 'compute', 1, { service: 'run' });

    res.json({ id: execId, status: 'completed', output: result.output, duration_ms: result.duration_ms, exit_code: result.exit_code });
  } catch (e) {
    await db.query(`UPDATE run_executions SET status='failed', output=$2 WHERE id=$1`, [execId, e.message]).catch(() => {});
    sendError(res, e, 'runRoutes');
  }
});

// History
router.get('/history', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const limit = Math.min(parseInt(req.query.limit) || 20, 100);
  try {
    const r = await db.query(
      `SELECT id, runtime, status, duration_ms, exit_code, created_at, completed_at
       FROM run_executions WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    res.json({ executions: r.rows });
  } catch (e) {
    sendError(res, e, 'runRoutes');
  }
});

// Get single execution
router.get('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT * FROM run_executions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Execution not found' });
    res.json({ execution: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'runRoutes');
  }
});

module.exports = router;
