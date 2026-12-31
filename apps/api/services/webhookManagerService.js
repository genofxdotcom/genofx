/**
 * Webhook Manager Service — RDS-backed
 * Manages user-defined webhooks: inbound (trigger workflows) and outbound (notify external URLs)
 */

const { query } = require('../config/db');
const crypto = require('crypto');
const { log } = require('../utils/logger');

// ── CRUD ──────────────────────────────────────────────────────────────────────

exports.listWebhooks = async (workspaceId) => {
  const result = await query(
    `SELECT * FROM workspace_webhooks WHERE workspace_id = $1 ORDER BY created_at DESC`,
    [workspaceId]
  );
  return result.rows;
};

exports.getWebhook = async (workspaceId, webhookId) => {
  const result = await query(
    `SELECT * FROM workspace_webhooks WHERE id = $1 AND workspace_id = $2`,
    [webhookId, workspaceId]
  );
  return result.rows[0] || null;
};

exports.createWebhook = async (workspaceId, userId, data) => {
  const { name, type, url, events, description } = data;
  const secret = crypto.randomBytes(24).toString('hex');
  const result = await query(
    `INSERT INTO workspace_webhooks (workspace_id, created_by, name, type, url, events, secret, description, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
     RETURNING *`,
    [workspaceId, userId, name, type || 'outbound', url || null, JSON.stringify(events || []), secret, description || null]
  );
  return result.rows[0];
};

exports.updateWebhook = async (workspaceId, webhookId, updates) => {
  const allowed = ['name', 'url', 'events', 'description', 'is_active'];
  const sets = ['updated_at = NOW()'];
  const vals = [webhookId, workspaceId];
  let i = 3;
  for (const [k, v] of Object.entries(updates)) {
    if (allowed.includes(k)) {
      sets.push(`${k} = $${i++}`);
      vals.push(k === 'events' ? JSON.stringify(v) : v);
    }
  }
  const result = await query(
    `UPDATE workspace_webhooks SET ${sets.join(', ')} WHERE id = $1 AND workspace_id = $2 RETURNING *`,
    vals
  );
  return result.rows[0];
};

exports.deleteWebhook = async (workspaceId, webhookId) => {
  await query(
    `DELETE FROM workspace_webhooks WHERE id = $1 AND workspace_id = $2`,
    [webhookId, workspaceId]
  );
};

exports.rotateSecret = async (workspaceId, webhookId) => {
  const secret = crypto.randomBytes(24).toString('hex');
  const result = await query(
    `UPDATE workspace_webhooks SET secret = $1, updated_at = NOW() WHERE id = $2 AND workspace_id = $3 RETURNING *`,
    [secret, webhookId, workspaceId]
  );
  return result.rows[0];
};

// ── Delivery history ──────────────────────────────────────────────────────────

exports.getDeliveries = async (workspaceId, webhookId, limit = 50) => {
  const result = await query(
    `SELECT d.* FROM webhook_deliveries d
     JOIN workspace_webhooks w ON d.webhook_id = w.id
     WHERE d.webhook_id = $1 AND w.workspace_id = $2
     ORDER BY d.created_at DESC LIMIT $3`,
    [webhookId, workspaceId, limit]
  );
  return result.rows;
};

exports.recordDelivery = async (webhookId, payload, statusCode, responseBody, durationMs) => {
  try {
    await query(
      `INSERT INTO webhook_deliveries (webhook_id, payload, status_code, response_body, duration_ms, success)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [webhookId, JSON.stringify(payload), statusCode, responseBody?.slice(0, 2000), durationMs, statusCode >= 200 && statusCode < 300]
    );
  } catch (e) {
    log.warn('[webhookManager] Failed to record delivery', { error: e.message });
  }
};

// ── Outbound delivery ─────────────────────────────────────────────────────────

exports.deliver = async (webhook, event, payload) => {
  if (!webhook.url || !webhook.is_active) return;
  const events = Array.isArray(webhook.events) ? webhook.events : JSON.parse(webhook.events || '[]');
  if (events.length > 0 && !events.includes(event) && !events.includes('*')) return;

  const body = JSON.stringify({ event, data: payload, timestamp: new Date().toISOString() });
  const sig = crypto.createHmac('sha256', webhook.secret).update(body).digest('hex');
  const start = Date.now();

  try {
    const res = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GenofX-Signature': `sha256=${sig}`,
        'X-GenofX-Event': event,
      },
      body,
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text().catch(() => '');
    await exports.recordDelivery(webhook.id, { event, data: payload }, res.status, text, Date.now() - start);
  } catch (e) {
    await exports.recordDelivery(webhook.id, { event, data: payload }, 0, e.message, Date.now() - start);
  }
};

// ── Inbound webhook handler ───────────────────────────────────────────────────

exports.handleInbound = async (workspaceId, webhookId, rawBody, signature) => {
  const webhook = await exports.getWebhook(workspaceId, webhookId);
  if (!webhook || !webhook.is_active || webhook.type !== 'inbound') {
    throw Object.assign(new Error('Webhook not found or inactive'), { status: 404 });
  }

  // Verify signature if provided
  if (signature) {
    const expected = `sha256=${crypto.createHmac('sha256', webhook.secret).update(rawBody).digest('hex')}`;
    if (signature !== expected) {
      throw Object.assign(new Error('Invalid signature'), { status: 401 });
    }
  }

  // Parse payload
  let payload;
  try { payload = JSON.parse(rawBody); } catch { payload = { raw: rawBody }; }

  // Record delivery
  await exports.recordDelivery(webhook.id, payload, 200, 'accepted', 0);

  // Trigger associated workflows
  if (webhook.workflow_id) {
    try {
      const workflowService = require('./workflowService');
      await workflowService.executeWorkflow(workspaceId, webhook.workflow_id, { webhook: payload });
    } catch (e) {
      log.warn('[webhookManager] Workflow trigger failed', { error: e.message });
    }
  }

  return { received: true, webhookId };
};

// ── Test delivery ─────────────────────────────────────────────────────────────

exports.testWebhook = async (workspaceId, webhookId) => {
  const webhook = await exports.getWebhook(workspaceId, webhookId);
  if (!webhook) throw new Error('Webhook not found');
  if (webhook.type === 'inbound') {
    return { message: 'Inbound webhooks receive data — use the endpoint URL to send a test payload.' };
  }
  await exports.deliver(webhook, 'test', { message: 'This is a test delivery from GenofX', timestamp: new Date().toISOString() });
  return { sent: true };
};
