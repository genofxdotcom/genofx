// ── data-store stub (legacy removed — use RDS via db.query()) ──
const _noopClient = { send: async () => ({}) };
const dataStore = { put: async () => ({}), get: async () => ({}), update: async () => ({}), delete: async () => ({}), query: async () => ({ Items: [] }), scan: async () => ({ Items: [] }) };
const dynamodb = dataStore;
// Webhook Management Service
// Handles webhook registration, delivery, retries, and logging

const AWS = require('aws-sdk');
const crypto = require('crypto');
const axios = require('axios');

const sqs = new AWS.SQS();

const WEBHOOK_QUEUE_URL = process.env.WEBHOOK_QUEUE_URL;
const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 5000, 15000]; // 1s, 5s, 15s

/**
 * Register a new webhook
 */
async function registerWebhook(workspaceId, webhookData) {
  const {
    url,
    events, // Array of event types to listen to
    secret, // Optional: for HMAC signature verification
    active = true,
    description = ''
  } = webhookData;

  if (!url || !events || events.length === 0) {
    throw new Error('URL and events are required');
  }

  // Validate URL
  try {
    new URL(url);
  } catch (error) {
    throw new Error('Invalid webhook URL');
  }

  const webhookId = `webhook_${workspaceId}_${Date.now()}`;
  
  // Generate secret if not provided
  const webhookSecret = secret || crypto.randomBytes(32).toString('hex');

  const webhook = {
    webhookId,
    workspaceId,
    url,
    events,
    secret: webhookSecret,
    active,
    description,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    stats: {
      totalDeliveries: 0,
      successfulDeliveries: 0,
      failedDeliveries: 0,
      lastDeliveryAt: null,
      lastSuccess: null,
      lastFailure: null
    }
  };

  await dataStore.put({
    TableName: 'genofx-webhooks',
    Item: webhook
  }).promise();

  return {
    webhookId: webhook.webhookId,
    url: webhook.url,
    events: webhook.events,
    secret: webhookSecret, // Return secret only once during registration
    active: webhook.active
  };
}

/**
 * Get webhooks for workspace
 */
async function getWebhooks(workspaceId) {
  const result = await dataStore.query({
    TableName: 'genofx-webhooks',
    IndexName: 'WorkspaceIndex',
    KeyConditionExpression: 'workspaceId = :wsId',
    ExpressionAttributeValues: {
      ':wsId': workspaceId
    }
  }).promise();

  return result.Items.map(webhook => ({
    ...webhook,
    secret: '***' + webhook.secret.slice(-4) // Mask secret for security
  }));
}

/**
 * Update webhook
 */
async function updateWebhook(webhookId, updates) {
  const allowedUpdates = ['url', 'events', 'active', 'description'];
  const updateExpressions = [];
  const expressionAttributeValues = {
    ':updatedAt': new Date().toISOString()
  };
  const expressionAttributeNames = {};

  Object.keys(updates).forEach(key => {
    if (allowedUpdates.includes(key)) {
      updateExpressions.push(`#${key} = :${key}`);
      expressionAttributeValues[`:${key}`] = updates[key];
      expressionAttributeNames[`#${key}`] = key;
    }
  });

  updateExpressions.push('#updatedAt = :updatedAt');
  expressionAttributeNames['#updatedAt'] = 'updatedAt';

  await dataStore.update({
    TableName: 'genofx-webhooks',
    Key: { webhookId },
    UpdateExpression: `SET ${updateExpressions.join(', ')}`,
    ExpressionAttributeNames: expressionAttributeNames,
    ExpressionAttributeValues: expressionAttributeValues
  }).promise();

  return { success: true };
}

/**
 * Delete webhook
 */
async function deleteWebhook(webhookId) {
  await dataStore.delete({
    TableName: 'genofx-webhooks',
    Key: { webhookId }
  }).promise();

  return { success: true };
}

/**
 * Generate HMAC signature for webhook payload
 */
function generateSignature(payload, secret) {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(JSON.stringify(payload));
  return hmac.digest('hex');
}

/**
 * Verify webhook signature
 */
function verifySignature(payload, signature, secret) {
  const expectedSignature = generateSignature(payload, secret);
  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}

/**
 * Trigger webhook event
 */
async function triggerWebhook(workspaceId, eventType, eventData) {
  // Get all active webhooks for this workspace that listen to this event
  const webhooks = await dataStore.query({
    TableName: 'genofx-webhooks',
    IndexName: 'WorkspaceIndex',
    KeyConditionExpression: 'workspaceId = :wsId',
    FilterExpression: 'active = :active AND contains(events, :eventType)',
    ExpressionAttributeValues: {
      ':wsId': workspaceId,
      ':active': true,
      ':eventType': eventType
    }
  }).promise();

  if (!webhooks.Items || webhooks.Items.length === 0) {
    console.log(`No active webhooks for event ${eventType} in workspace ${workspaceId}`);
    return;
  }

  // Queue webhook deliveries
  const deliveries = webhooks.Items.map(webhook => 
    queueWebhookDelivery(webhook, eventType, eventData)
  );

  await Promise.all(deliveries);
  
  return {
    eventType,
    webhooksTriggered: webhooks.Items.length
  };
}

/**
 * Queue webhook delivery in SQS
 */
async function queueWebhookDelivery(webhook, eventType, eventData) {
  const deliveryId = `delivery_${webhook.webhookId}_${Date.now()}`;

  const payload = {
    event: eventType,
    workspaceId: webhook.workspaceId,
    timestamp: new Date().toISOString(),
    data: eventData
  };

  const message = {
    deliveryId,
    webhookId: webhook.webhookId,
    url: webhook.url,
    payload,
    signature: generateSignature(payload, webhook.secret),
    attempt: 0,
    maxRetries: MAX_RETRIES
  };

  // Send to SQS for async processing
  await sqs.sendMessage({
    QueueUrl: WEBHOOK_QUEUE_URL,
    MessageBody: JSON.stringify(message),
    MessageAttributes: {
      webhookId: {
        DataType: 'String',
        StringValue: webhook.webhookId
      },
      eventType: {
        DataType: 'String',
        StringValue: eventType
      }
    }
  }).promise();

  return deliveryId;
}

/**
 * Deliver webhook (called by SQS worker)
 */
async function deliverWebhook(message) {
  const { deliveryId, webhookId, url, payload, signature, attempt } = message;

  const deliveryLog = {
    deliveryId,
    webhookId,
    url,
    eventType: payload.event,
    attempt,
    timestamp: new Date().toISOString()
  };

  try {
    // Make HTTP POST request
    const response = await axios.post(url, payload, {
      headers: {
        'Content-Type': 'application/json',
        'X-GenOfX-Signature': signature,
        'X-GenOfX-Event': payload.event,
        'X-GenOfX-Delivery': deliveryId,
        'User-Agent': 'GenOfX-Webhooks/1.0'
      },
      timeout: 10000, // 10 second timeout
      validateStatus: (status) => status >= 200 && status < 300
    });

    // Success
    deliveryLog.status = 'success';
    deliveryLog.statusCode = response.status;
    deliveryLog.responseTime = response.headers['x-response-time'] || null;

    await updateWebhookStats(webhookId, 'success');
    await saveDeliveryLog(deliveryLog);

    console.log(`✓ Webhook delivered: ${deliveryId}`);
    return { success: true };

  } catch (error) {
    // Failure
    deliveryLog.status = 'failed';
    deliveryLog.statusCode = error.response?.status || null;
    deliveryLog.error = error.message;
    deliveryLog.errorDetails = error.response?.data || null;

    // Retry logic
    if (attempt < MAX_RETRIES) {
      const retryDelay = RETRY_DELAYS[attempt] || 15000;
      console.log(`⚠ Webhook delivery failed, retrying in ${retryDelay}ms: ${deliveryId}`);
      
      // Re-queue with incremented attempt
      await new Promise(resolve => setTimeout(resolve, retryDelay));
      return await deliverWebhook({
        ...message,
        attempt: attempt + 1
      });
    }

    // Max retries exceeded
    console.error(`✗ Webhook delivery failed after ${MAX_RETRIES} attempts: ${deliveryId}`);
    deliveryLog.maxRetriesExceeded = true;

    await updateWebhookStats(webhookId, 'failed');
    await saveDeliveryLog(deliveryLog);

    // Optionally disable webhook after multiple failures
    await checkAndDisableWebhook(webhookId);

    return { success: false, error: error.message };
  }
}

/**
 * Update webhook delivery statistics
 */
async function updateWebhookStats(webhookId, result) {
  const timestamp = new Date().toISOString();

  const updateExpression = result === 'success'
    ? 'ADD stats.totalDeliveries :one, stats.successfulDeliveries :one SET stats.lastDeliveryAt = :timestamp, stats.lastSuccess = :timestamp'
    : 'ADD stats.totalDeliveries :one, stats.failedDeliveries :one SET stats.lastDeliveryAt = :timestamp, stats.lastFailure = :timestamp';

  await dataStore.update({
    TableName: 'genofx-webhooks',
    Key: { webhookId },
    UpdateExpression: updateExpression,
    ExpressionAttributeValues: {
      ':one': 1,
      ':timestamp': timestamp
    }
  }).promise();
}

/**
 * Save webhook delivery log
 */
async function saveDeliveryLog(log) {
  await dataStore.put({
    TableName: 'genofx-webhook-logs',
    Item: {
      ...log,
      ttl: Math.floor(Date.now() / 1000) + (90 * 24 * 60 * 60) // 90 days TTL
    }
  }).promise();
}

/**
 * Check webhook failure rate and auto-disable if needed
 */
async function checkAndDisableWebhook(webhookId) {
  const webhook = await dataStore.get({
    TableName: 'genofx-webhooks',
    Key: { webhookId }
  }).promise();

  if (!webhook.Item) return;

  const stats = webhook.Item.stats || {};
  const totalDeliveries = stats.totalDeliveries || 0;
  const failedDeliveries = stats.failedDeliveries || 0;

  // Disable if >80% failure rate and >10 attempts
  if (totalDeliveries > 10 && (failedDeliveries / totalDeliveries) > 0.8) {
    console.log(`⚠ Auto-disabling webhook ${webhookId} due to high failure rate`);
    
    await dataStore.update({
      TableName: 'genofx-webhooks',
      Key: { webhookId },
      UpdateExpression: 'SET active = :false, disabledReason = :reason, disabledAt = :timestamp',
      ExpressionAttributeValues: {
        ':false': false,
        ':reason': 'High failure rate (>80%)',
        ':timestamp': new Date().toISOString()
      }
    }).promise();
  }
}

/**
 * Get webhook delivery logs
 */
async function getWebhookLogs(webhookId, limit = 50) {
  const result = await dataStore.query({
    TableName: 'genofx-webhook-logs',
    IndexName: 'WebhookIdIndex',
    KeyConditionExpression: 'webhookId = :webhookId',
    ExpressionAttributeValues: {
      ':webhookId': webhookId
    },
    Limit: limit,
    ScanIndexForward: false // Most recent first
  }).promise();

  return result.Items;
}

/**
 * Test webhook delivery
 */
async function testWebhook(webhookId) {
  const webhook = await dataStore.get({
    TableName: 'genofx-webhooks',
    Key: { webhookId }
  }).promise();

  if (!webhook.Item) {
    throw new Error('Webhook not found');
  }

  // Send test event
  return await deliverWebhook({
    deliveryId: `test_${webhookId}_${Date.now()}`,
    webhookId: webhook.Item.webhookId,
    url: webhook.Item.url,
    payload: {
      event: 'webhook.test',
      workspaceId: webhook.Item.workspaceId,
      timestamp: new Date().toISOString(),
      data: { message: 'This is a test webhook delivery' }
    },
    signature: generateSignature({
      event: 'webhook.test',
      data: { message: 'This is a test webhook delivery' }
    }, webhook.Item.secret),
    attempt: 0,
    maxRetries: 0 // Don't retry test webhooks
  });
}

/**
 * Get webhook statistics
 */
async function getWebhookStats(webhookId) {
  const webhook = await dataStore.get({
    TableName: 'genofx-webhooks',
    Key: { webhookId }
  }).promise();

  if (!webhook.Item) {
    throw new Error('Webhook not found');
  }

  const stats = webhook.Item.stats || {};
  const successRate = stats.totalDeliveries > 0
    ? ((stats.successfulDeliveries / stats.totalDeliveries) * 100).toFixed(2)
    : 0;

  return {
    webhookId,
    url: webhook.Item.url,
    active: webhook.Item.active,
    totalDeliveries: stats.totalDeliveries || 0,
    successfulDeliveries: stats.successfulDeliveries || 0,
    failedDeliveries: stats.failedDeliveries || 0,
    successRate: parseFloat(successRate),
    lastDeliveryAt: stats.lastDeliveryAt,
    lastSuccess: stats.lastSuccess,
    lastFailure: stats.lastFailure
  };
}

/**
 * Batch trigger webhooks for multiple events
 */
async function batchTriggerWebhooks(workspaceId, events) {
  const triggers = events.map(event =>
    triggerWebhook(workspaceId, event.type, event.data)
  );
  return await Promise.all(triggers);
}

module.exports = {
  registerWebhook,
  getWebhooks,
  updateWebhook,
  deleteWebhook,
  generateSignature,
  verifySignature,
  triggerWebhook,
  deliverWebhook,
  getWebhookLogs,
  testWebhook,
  getWebhookStats,
  batchTriggerWebhooks
};
