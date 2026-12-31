/**
 * PolarService - Polar.sh Billing Integration
 * 
 * Handles subscription management, invoicing, and webhook processing
 * via the Polar.sh API for Cloud OS billing.
 * 
 * Enterprise plan: $5/month base + usage-based overusage charges
 */

const { log } = require('../utils/logger');
const db = require('../config/db');
const emailService = require('./emailService');

// Configuration
const POLAR_API_KEY = process.env.POLAR_API_KEY || '';
const POLAR_ORGANIZATION_ID = process.env.POLAR_ORGANIZATION_ID || '';
const POLAR_WEBHOOK_SECRET = process.env.POLAR_WEBHOOK_SECRET || '';
const POLAR_BASE_URL = process.env.POLAR_BASE_URL || 'https://api.polar.sh/v1';
const POLAR_PRODUCT_ID = process.env.POLAR_PRODUCT_ID || 'enterprise_base';

/**
 * Make authenticated request to Polar.sh API
 */
async function polarRequest(method, path, body = null) {
  const url = `${POLAR_BASE_URL}${path}`;
  const headers = {
    'Authorization': `Bearer ${POLAR_API_KEY}`,
    'Content-Type': 'application/json'
  };

  const options = { method, headers };
  if (body) {
    options.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(`Polar API error: ${response.status} - ${JSON.stringify(data)}`);
    }

    return data;
  } catch (error) {
    log.error('[PolarService] API request failed', {
      method, path, error: error.message
    });
    throw error;
  }
}

/**
 * Create a new enterprise subscription for a user
 * @param {string} userId
 * @param {string} email - User's email for Polar.sh
 * @returns {Object} Subscription details
 */
async function createSubscription(userId, email) {
  if (!userId) throw new Error('User ID is required');
  if (!email) throw new Error('Email is required');

  try {
    log.info('[PolarService] Creating subscription', { userId, email });

    // Create or get customer in Polar
    const customer = await polarRequest('POST', '/customers', {
      email,
      metadata: { userId, platform: 'genofx-cloud-os' }
    });

    // Create subscription
    const subscription = await polarRequest('POST', '/subscriptions', {
      customer_id: customer.id,
      product_id: POLAR_PRODUCT_ID,
      metadata: { userId }
    });

    // Store subscription locally
    await db.query(
      `INSERT INTO user_subscriptions (user_id, tier, polar_subscription_id, polar_customer_id, status, started_at)
       VALUES ($1, 'enterprise', $2, $3, 'active', NOW())
       ON CONFLICT (user_id) WHERE status = 'active'
       DO UPDATE SET polar_subscription_id = $2, polar_customer_id = $3, tier = 'enterprise', updated_at = NOW()`,
      [userId, subscription.id, customer.id]
    );

    log.info('[PolarService] Subscription created', {
      userId,
      subscriptionId: subscription.id,
      customerId: customer.id
    });

    return {
      subscriptionId: subscription.id,
      customerId: customer.id,
      status: subscription.status,
      currentPeriodEnd: subscription.current_period_end
    };
  } catch (error) {
    log.error('[PolarService] Failed to create subscription', {
      userId, email, error: error.message
    });
    throw error;
  }
}

/**
 * Cancel a user's enterprise subscription
 * @param {string} userId
 */
async function cancelSubscription(userId) {
  if (!userId) throw new Error('User ID is required');

  try {
    log.info('[PolarService] Cancelling subscription', { userId });

    // Get current subscription
    const subResult = await db.query(
      `SELECT polar_subscription_id FROM user_subscriptions
       WHERE user_id = $1 AND status = 'active' AND tier = 'enterprise'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    if (subResult.rows.length === 0) {
      throw new Error('No active enterprise subscription found');
    }

    const polarSubId = subResult.rows[0].polar_subscription_id;

    // Cancel in Polar.sh
    if (polarSubId) {
      await polarRequest('DELETE', `/subscriptions/${polarSubId}`);
    }

    // Update local record
    await db.query(
      `UPDATE user_subscriptions SET status = 'cancelled', tier = 'free', updated_at = NOW()
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    );

    log.info('[PolarService] Subscription cancelled', { userId, polarSubId });

    return { success: true, tier: 'free' };
  } catch (error) {
    log.error('[PolarService] Failed to cancel subscription', {
      userId, error: error.message
    });
    throw error;
  }
}

/**
 * Create an invoice for overusage charges
 * @param {string} userId
 * @param {Object} charges - { computeHours, computeAmount, storageGb, storageAmount, totalAmount }
 * @returns {Object} Invoice details
 */
async function createInvoice(userId, charges) {
  if (!userId) throw new Error('User ID is required');
  if (!charges) throw new Error('Charges are required');

  try {
    log.info('[PolarService] Creating invoice', { userId, charges });

    // Get customer ID
    const subResult = await db.query(
      `SELECT polar_customer_id FROM user_subscriptions
       WHERE user_id = $1 AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );

    const customerId = subResult.rows[0]?.polar_customer_id;

    // Create invoice in Polar
    let polarInvoiceId = null;
    if (customerId && charges.totalAmount > 0) {
      try {
        const invoice = await polarRequest('POST', '/invoices', {
          customer_id: customerId,
          amount: Math.round(charges.totalAmount * 100), // cents
          currency: 'usd',
          description: `Cloud OS overusage - ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`,
          metadata: {
            userId,
            computeHours: charges.computeHours,
            storageGb: charges.storageGb
          }
        });
        polarInvoiceId = invoice.id;
      } catch (polarError) {
        log.warn('[PolarService] Polar invoice creation failed, storing locally', {
          userId, error: polarError.message
        });
      }
    }

    // Store invoice locally
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const periodEnd = new Date(now.getFullYear(), now.getMonth(), 0);

    const result = await db.query(
      `INSERT INTO billing_invoices (user_id, polar_invoice_id, period_start, period_end, base_amount, compute_overage, storage_overage, total_amount, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [userId, polarInvoiceId, periodStart, periodEnd, 5.00, charges.computeAmount || 0, charges.storageAmount || 0, charges.totalAmount, 'pending']
    );

    log.info('[PolarService] Invoice created', {
      userId, invoiceId: result.rows[0].id, polarInvoiceId, total: charges.totalAmount
    });

    return {
      id: result.rows[0].id,
      polarInvoiceId,
      totalAmount: charges.totalAmount,
      periodStart,
      periodEnd,
      status: 'pending'
    };
  } catch (error) {
    log.error('[PolarService] Failed to create invoice', {
      userId, error: error.message
    });
    throw error;
  }
}

/**
 * Handle Polar.sh webhook events
 * @param {Object} event - Webhook event payload
 */
async function handleWebhook(event) {
  if (!event || !event.type) {
    throw new Error('Invalid webhook event');
  }

  try {
    log.info('[PolarService] Processing webhook', { type: event.type, id: event.id });

    switch (event.type) {
      case 'subscription.created':
      case 'subscription.updated': {
        const sub = event.data;
        const userId = sub.metadata?.userId;
        if (userId) {
          await db.query(
            `UPDATE user_subscriptions SET status = $1, updated_at = NOW()
             WHERE user_id = $2 AND polar_subscription_id = $3`,
            [sub.status === 'active' ? 'active' : sub.status, userId, sub.id]
          );
          // Send subscription email on creation
          if (event.type === 'subscription.created') {
            const userRes = await db.query('SELECT email, username FROM users WHERE id = $1', [userId]);
            if (userRes.rows[0]) {
              emailService.send('subscription-started', {
                to: userRes.rows[0].email,
                name: userRes.rows[0].username,
                plan: 'Enterprise',
                amount: '7',
              }).catch(() => {});
            }
          }
        }
        break;
      }

      case 'subscription.cancelled': {
        const sub = event.data;
        const userId = sub.metadata?.userId;
        if (userId) {
          await db.query(
            `UPDATE user_subscriptions SET status = 'cancelled', tier = 'free', updated_at = NOW()
             WHERE user_id = $1 AND polar_subscription_id = $2`,
            [userId, sub.id]
          );
          // Send cancellation email
          const userRes = await db.query('SELECT email, username FROM users WHERE id = $1', [userId]);
          if (userRes.rows[0]) {
            emailService.send('subscription-cancelled', {
              to: userRes.rows[0].email,
              name: userRes.rows[0].username,
              endDate: sub.current_period_end || 'the end of your billing period',
            }).catch(() => {});
          }
        }
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data;
        if (invoice.id) {
          await db.query(
            `UPDATE billing_invoices SET status = 'paid', paid_at = NOW()
             WHERE polar_invoice_id = $1`,
            [invoice.id]
          );
          // Send payment success email
          if (invoice.metadata?.userId) {
            const userRes = await db.query('SELECT email, username FROM users WHERE id = $1', [invoice.metadata.userId]);
            if (userRes.rows[0]) {
              emailService.send('payment-success', {
                to: userRes.rows[0].email,
                name: userRes.rows[0].username,
                amount: ((invoice.amount_due || 0) / 100).toFixed(2),
              }).catch(() => {});
            }
          }
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data;
        if (invoice.id) {
          await db.query(
            `UPDATE billing_invoices SET status = 'failed'
             WHERE polar_invoice_id = $1`,
            [invoice.id]
          );
          // Send payment failed email
          if (invoice.metadata?.userId) {
            const userRes = await db.query('SELECT email, username FROM users WHERE id = $1', [invoice.metadata.userId]);
            if (userRes.rows[0]) {
              emailService.send('payment-failed', {
                to: userRes.rows[0].email,
                name: userRes.rows[0].username,
                amount: ((invoice.amount_due || 0) / 100).toFixed(2),
              }).catch(() => {});
            }
          }
        }
        break;
      }

      default:
        log.debug('[PolarService] Unhandled webhook event type', { type: event.type });
    }

    return { processed: true, type: event.type };
  } catch (error) {
    log.error('[PolarService] Webhook processing failed', {
      type: event.type, error: error.message
    });
    throw error;
  }
}

/**
 * Verify webhook signature
 * @param {string} payload - Raw request body
 * @param {string} signature - Webhook signature header
 * @returns {boolean}
 */
function verifyWebhookSignature(payload, signature) {
  if (!POLAR_WEBHOOK_SECRET) {
    log.warn('[PolarService] Webhook secret not configured');
    return false;
  }

  const crypto = require('crypto');
  const expected = crypto
    .createHmac('sha256', POLAR_WEBHOOK_SECRET)
    .update(payload)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature || ''),
    Buffer.from(expected)
  );
}

/**
 * Get user's invoices
 * @param {string} userId
 * @returns {Array} Invoice history
 */
async function getInvoices(userId) {
  if (!userId) throw new Error('User ID is required');

  try {
    const result = await db.query(
      `SELECT * FROM billing_invoices WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );

    return result.rows.map(row => ({
      id: row.id,
      polarInvoiceId: row.polar_invoice_id,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      baseAmount: parseFloat(row.base_amount),
      computeOverage: parseFloat(row.compute_overage),
      storageOverage: parseFloat(row.storage_overage),
      totalAmount: parseFloat(row.total_amount),
      status: row.status,
      paidAt: row.paid_at,
      createdAt: row.created_at
    }));
  } catch (error) {
    log.error('[PolarService] Failed to get invoices', { userId, error: error.message });
    throw error;
  }
}

module.exports = {
  createSubscription,
  cancelSubscription,
  createInvoice,
  handleWebhook,
  verifyWebhookSignature,
  getInvoices
};
