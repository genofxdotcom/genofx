/**
 * queueService — Cloudflare-Queues-style message queues, PG-backed.
 *
 * wrangler `[[queues.producers]] {binding, queue}` + `[[queues.consumers]]
 * {queue, max_batch_size, max_retries}` both map here. A worker's
 * env.BINDING.send(body) lands in queue_messages; the server poller delivers
 * batches to the consumer worker's `queue(batch, env)` export. Failures retry
 * with backoff; past max_retries messages dead-letter (kept, visible in UI).
 * Every send + delivery is metered as queue_ops (micro charge).
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

async function ensureTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS genofx_queues (
      id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      consumer_worker_id TEXT,
      max_batch_size INT DEFAULT 10,
      max_retries INT DEFAULT 3,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (user_id, name)
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS queue_messages (
      id BIGSERIAL PRIMARY KEY,
      queue_id TEXT NOT NULL,
      body TEXT NOT NULL,
      attempts INT DEFAULT 0,
      status TEXT DEFAULT 'pending',
      available_at TIMESTAMPTZ DEFAULT NOW(),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_queue_messages_due ON queue_messages (queue_id, status, available_at)`);
}
ensureTables().catch(() => {});

const meter = () => require('./creditService');

async function createQueue(userId, name, { consumerWorkerId = null, maxBatchSize = 10, maxRetries = 3 } = {}) {
  const r = await db.query(
    `INSERT INTO genofx_queues (user_id, name, consumer_worker_id, max_batch_size, max_retries)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [String(userId), name, consumerWorkerId, Math.min(100, Math.max(1, maxBatchSize | 0 || 10)), Math.min(10, Math.max(0, maxRetries | 0 ?? 3))]
  );
  return r.rows[0];
}

async function listQueues(userId) {
  const r = await db.query(
    `SELECT q.*, 
            COUNT(m.id) FILTER (WHERE m.status='pending') AS depth,
            COUNT(m.id) FILTER (WHERE m.status='dead') AS dead
       FROM genofx_queues q LEFT JOIN queue_messages m ON m.queue_id = q.id
      WHERE q.user_id=$1 GROUP BY q.id ORDER BY q.created_at DESC`, [String(userId)]);
  return r.rows;
}

async function findQueue(userId, name) {
  const r = await db.query(`SELECT * FROM genofx_queues WHERE user_id=$1 AND name=$2`, [String(userId), name]);
  return r.rows[0] || null;
}

async function deleteQueue(userId, name) {
  const q = await findQueue(userId, name);
  if (!q) return false;
  await db.query(`DELETE FROM queue_messages WHERE queue_id=$1`, [q.id]);
  await db.query(`DELETE FROM genofx_queues WHERE id=$1`, [q.id]);
  return true;
}

/** Producer send. Body may be any JSON. Returns the message id. */
async function send(userId, name, bodies) {
  const q = await findQueue(userId, name);
  if (!q) throw Object.assign(new Error(`Queue "${name}" does not exist. Create it first (dashboard Queues tab or POST /api/queues).`), { status: 404 });
  const list = Array.isArray(bodies) ? bodies : [bodies];
  if (!list.length) throw Object.assign(new Error('Nothing to send'), { status: 400 });
  const ids = [];
  for (const b of list.slice(0, 100)) { // ponytail: 100 msgs/call ceiling
    const r = await db.query(`INSERT INTO queue_messages (queue_id, body) VALUES ($1,$2) RETURNING id`, [q.id, JSON.stringify(b ?? null)]);
    ids.push(r.rows[0].id);
  }
  meter().meterAndCharge(String(userId), 'queue_ops', list.length, { service: 'workers' }).catch(() => {});
  return { ids, count: ids.length };
}

/** Claim one due batch for a queue's consumer (called by the poller). */
async function claimBatch(queue) {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `SELECT id, body, attempts, created_at FROM queue_messages
        WHERE queue_id=$1 AND status='pending' AND available_at <= NOW()
        ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [queue.id, queue.max_batch_size || 10]);
    if (!r.rows.length) { await client.query('COMMIT'); return null; }
    const ids = r.rows.map(x => x.id);
    await client.query(`UPDATE queue_messages SET status='delivering' WHERE id = ANY($1)`, [ids]);
    await client.query('COMMIT');
    return {
      queue,
      messages: r.rows.map(m => ({ id: String(m.id), timestamp: m.created_at, body: JSON.parse(m.body), attempts: m.attempts })),
      _ids: ids,
    };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
}

/** Consumer succeeded — ack (delete). */
async function ackBatch(batch) {
  await db.query(`DELETE FROM queue_messages WHERE id = ANY($1)`, [batch._ids]);
  meter().meterAndCharge(batch.queue.user_id, 'queue_ops', batch._ids.length, { service: 'workers' }).catch(() => {});
  meter().meterAndCharge(batch.queue.user_id, 'compute', 1, { service: 'workers' }).catch(() => {}); // one consumer invocation per batch
}

/** Consumer failed — retry with backoff, or dead-letter past max_retries. */
async function retryBatch(batch, errorMessage) {
  const max = batch.queue.max_retries ?? 3;
  await db.query(
    `UPDATE queue_messages SET
       attempts = attempts + 1,
       status = CASE WHEN attempts + 1 > $2 THEN 'dead' ELSE 'pending' END,
       available_at = NOW() + (LEAST(attempts + 1, 6) * INTERVAL '10 seconds')
     WHERE id = ANY($1)`,
    [batch._ids, max]);
  if (errorMessage) log.warn('[queues] consumer failed', { queue: batch.queue.name, error: errorMessage.slice(0, 150), messages: batch._ids.length });
}

/** All queues that have a consumer worker configured (for the poller). */
async function consumerQueues() {
  const r = await db.query(`SELECT * FROM genofx_queues WHERE consumer_worker_id IS NOT NULL`);
  return r.rows;
}

async function purgeDead(userId, name) {
  const q = await findQueue(userId, name);
  if (!q) return 0;
  const r = await db.query(`DELETE FROM queue_messages WHERE queue_id=$1 AND status='dead' RETURNING id`, [q.id]);
  return r.rows.length;
}

module.exports = { ensureTables, createQueue, listQueues, findQueue, deleteQueue, send, claimBatch, ackBatch, retryBatch, consumerQueues, purgeDead };
