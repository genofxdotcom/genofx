const db = require('../config/db');
const crypto = require('crypto');
const axios = require('axios');

class WebhookManagementService {
  /**
   * Create a new webhook
   */
  async createWebhook(workspaceId, userId, name, url, events = []) {
    const webhookId = crypto.randomUUID();
    const secret = crypto.randomBytes(32).toString('hex');

    const result = await db.query(
      `INSERT INTO webhooks (id, workspace_id, user_id, name, url, secret, events, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
       RETURNING id, name, url, events, created_at, updated_at, is_active`,
      [webhookId, workspaceId, userId, name, url, secret, JSON.stringify(events)]
    );

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      events: JSON.parse(row.events),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active
    };
  }

  /**
   * List all webhooks for a workspace
   */
  async listWebhooks(workspaceId, limit = 50, offset = 0) {
    const result = await db.query(
      `SELECT id, name, url, events, created_at, updated_at, is_active, last_triggered_at
       FROM webhooks
       WHERE workspace_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [workspaceId, limit, offset]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      url: row.url,
      events: JSON.parse(row.events),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active,
      lastTriggeredAt: row.last_triggered_at
    }));
  }

  /**
   * Get a specific webhook
   */
  async getWebhook(webhookId, workspaceId) {
    const result = await db.query(
      `SELECT id, name, url, events, created_at, updated_at, is_active, last_triggered_at
       FROM webhooks
       WHERE id = $1 AND workspace_id = $2`,
      [webhookId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Webhook not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      events: JSON.parse(row.events),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active,
      lastTriggeredAt: row.last_triggered_at
    };
  }

  /**
   * Update a webhook
   */
  async updateWebhook(webhookId, workspaceId, updates) {
    const { name, url, events } = updates;

    const result = await db.query(
      `UPDATE webhooks
       SET name = COALESCE($1, name),
           url = COALESCE($2, url),
           events = COALESCE($3, events),
           updated_at = NOW()
       WHERE id = $4 AND workspace_id = $5
       RETURNING id, name, url, events, created_at, updated_at, is_active`,
      [
        name || null,
        url || null,
        events ? JSON.stringify(events) : null,
        webhookId,
        workspaceId
      ]
    );

    if (result.rows.length === 0) {
      throw new Error('Webhook not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      url: row.url,
      events: JSON.parse(row.events),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active
    };
  }

  /**
   * Delete a webhook
   */
  async deleteWebhook(webhookId, workspaceId) {
    const result = await db.query(
      `DELETE FROM webhooks
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name`,
      [webhookId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Webhook not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name
    };
  }

  /**
   * Test a webhook by sending a test payload
   */
  async testWebhook(webhookId, workspaceId) {
    const webhook = await this.getWebhook(webhookId, workspaceId);

    const testPayload = {
      event: 'webhook.test',
      timestamp: new Date().toISOString(),
      data: {
        message: 'This is a test webhook payload'
      }
    };

    try {
      const response = await axios.post(webhook.url, testPayload, {
        timeout: 5000,
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Event': 'webhook.test'
        }
      });

      // Log successful test
      await this.logWebhookEvent(webhookId, 'webhook.test', true, response.status);

      return {
        success: true,
        statusCode: response.status,
        message: 'Webhook test successful',
        testedAt: new Date()
      };
    } catch (error) {
      // Log failed test
      await this.logWebhookEvent(webhookId, 'webhook.test', false, error.response?.status || 0, error.message);

      throw new Error(`Webhook test failed: ${error.message}`);
    }
  }

  /**
   * Enable a webhook
   */
  async enableWebhook(webhookId, workspaceId) {
    const result = await db.query(
      `UPDATE webhooks
       SET is_active = true, updated_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name, is_active`,
      [webhookId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Webhook not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      isActive: result.rows[0].is_active
    };
  }

  /**
   * Disable a webhook
   */
  async disableWebhook(webhookId, workspaceId) {
    const result = await db.query(
      `UPDATE webhooks
       SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name, is_active`,
      [webhookId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Webhook not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      isActive: result.rows[0].is_active
    };
  }

  /**
   * Log a webhook event
   */
  async logWebhookEvent(webhookId, event, success, statusCode = null, errorMessage = null) {
    await db.query(
      `INSERT INTO webhook_logs (webhook_id, event, success, status_code, error_message, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [webhookId, event, success, statusCode, errorMessage]
    );

    // Update last_triggered_at
    if (success) {
      await db.query(
        `UPDATE webhooks SET last_triggered_at = NOW() WHERE id = $1`,
        [webhookId]
      );
    }
  }

  /**
   * Get webhook event logs
   */
  async getWebhookLogs(webhookId, workspaceId, limit = 100, offset = 0) {
    const result = await db.query(
      `SELECT l.id, l.event, l.success, l.status_code, l.error_message, l.created_at
       FROM webhook_logs l
       JOIN webhooks w ON l.webhook_id = w.id
       WHERE l.webhook_id = $1 AND w.workspace_id = $2
       ORDER BY l.created_at DESC
       LIMIT $3 OFFSET $4`,
      [webhookId, workspaceId, limit, offset]
    );

    return result.rows.map(row => ({
      id: row.id,
      event: row.event,
      success: row.success,
      statusCode: row.status_code,
      errorMessage: row.error_message,
      createdAt: row.created_at
    }));
  }

  /**
   * Get webhook statistics
   */
  async getWebhookStats(workspaceId) {
    const result = await db.query(
      `SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN is_active = true THEN 1 ELSE 0 END) as active,
        COUNT(DISTINCT events) as eventTypes
       FROM webhooks
       WHERE workspace_id = $1`,
      [workspaceId]
    );

    const row = result.rows[0];
    return {
      total: parseInt(row.total),
      active: parseInt(row.active),
      eventTypes: parseInt(row.eventTypes)
    };
  }

  /**
   * Trigger a webhook event
   */
  async triggerWebhook(workspaceId, event, data) {
    // Get all active webhooks subscribed to this event
    const result = await db.query(
      `SELECT id, url, secret FROM webhooks
       WHERE workspace_id = $1 AND is_active = true AND events @> $2`,
      [workspaceId, JSON.stringify([event])]
    );

    const webhooks = result.rows;

    for (const webhook of webhooks) {
      try {
        const payload = {
          event,
          timestamp: new Date().toISOString(),
          data
        };

        await axios.post(webhook.url, payload, {
          timeout: 5000,
          headers: {
            'Content-Type': 'application/json',
            'X-Webhook-Event': event,
            'X-Webhook-Secret': webhook.secret
          }
        });

        await this.logWebhookEvent(webhook.id, event, true);
      } catch (error) {
        await this.logWebhookEvent(webhook.id, event, false, error.response?.status || 0, error.message);
      }
    }
  }
}

module.exports = new WebhookManagementService();

