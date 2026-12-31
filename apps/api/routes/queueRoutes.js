const { sendError } = require('../utils/sendError');
/**
 * Queue routes — Cloudflare-Queues-style for Workers.
 *   GET    /api/queues            — list (with depth + dead letters)
 *   POST   /api/queues            — create {name, consumer_worker_id?, max_batch_size?, max_retries?}
 *   DELETE /api/queues/:name      — delete queue + messages
 *   POST   /api/queues/:name/send — produce {body} or {bodies: []}   (also called by worker bindings)
 *   POST   /api/queues/:name/purge — delete dead-lettered messages
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const queueService = require('../services/queueService');
const db = require('../config/db');

// Note: worker env.BINDING.send() calls /:name/send with the worker's SERVICE token —
// its sub IS the owner's user id, so plain requireAuth resolves ownership correctly.

router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const queues = await queueService.listQueues(userId);
    res.json({ queues: queues.map(q => ({
      id: q.id, name: q.name, depth: parseInt(q.depth || 0), dead: parseInt(q.dead || 0),
      consumer_worker_id: q.consumer_worker_id, max_batch_size: q.max_batch_size, max_retries: q.max_retries, created_at: q.created_at,
    })) });
  } catch (e) { sendError(res, e, 'queueRoutes'); }
});

router.post('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, consumer_worker_id, max_batch_size, max_retries } = req.body || {};
  if (!name || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(name)) return res.status(400).json({ error: 'Queue name required: lowercase letters, digits, dashes (2-41 chars)' });
  try {
    // optional consumer: must be the user's own worker
    if (consumer_worker_id) {
      const own = await db.query(`SELECT id FROM user_workers WHERE id=$1 AND user_id=$2`, [consumer_worker_id, userId]);
      if (!own.rows[0]) return res.status(404).json({ error: 'Consumer worker not found among your workers' });
    }
    const q = await queueService.createQueue(userId, name, { consumerWorkerId: consumer_worker_id || null, maxBatchSize: max_batch_size, maxRetries: max_retries });
    res.status(201).json({ queue: q });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'A queue with this name already exists' });
    sendError(res, e, 'queueRoutes');
  }
});

router.delete('/:name', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const ok = await queueService.deleteQueue(userId, req.params.name);
    ok ? res.json({ deleted: true }) : res.status(404).json({ error: 'Queue not found' });
  } catch (e) { sendError(res, e, 'queueRoutes'); }
});

// Producer endpoint — used by the dashboard AND by worker env.BINDING.send (service token
// carries worker_id; the queue owner is resolved from the worker's row).
router.post('/:name/send', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { body, bodies } = req.body || {};
  const payload = bodies != null ? bodies : body != null ? body : req.body;
  try {
    const out = await queueService.send(userId, req.params.name, payload);
    res.json(out);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:name/purge', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const purged = await queueService.purgeDead(userId, req.params.name);
    res.json({ purged });
  } catch (e) { sendError(res, e, 'queueRoutes'); }
});

module.exports = router;
