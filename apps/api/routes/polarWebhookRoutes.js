/**
 * Polar Webhook Routes — /api/billing/webhooks
 *
 * Handles subscription lifecycle events from Polar.sh:
 * - subscription.created  → set user plan to 'enterprise'
 * - subscription.updated  → update subscription status
 * - subscription.canceled → revert user plan to 'free' at period end
 * - order.created         → log payment
 *
 * Security: validates HMAC-SHA256 signature using POLAR_WEBHOOK_SECRET.
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { log } = require('../utils/logger');

/**
 * Verify Polar webhook signature.
 */
function verifySignature(payload, signature) {
  const crypto = require('crypto');
  const secret = process.env.POLAR_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch { return false; }
}

// Raw body parser for webhook signature verification
router.use(express.raw({ type: 'application/json' }));

router.post('/', async (req, res) => {
  const signature = req.headers['x-polar-signature'] || req.headers['polar-signature'] || '';
  const rawBody = typeof req.body === 'string' ? req.body : req.body.toString('utf8');

  // Verify signature. MANDATORY in production — never fail open.
  if (process.env.POLAR_WEBHOOK_SECRET) {
    if (!verifySignature(rawBody, signature)) {
      log.warn('[PolarWebhook] Invalid signature');
      return res.status(401).json({ error: 'Invalid signature' });
    }
  } else if (process.env.NODE_ENV === 'production') {
    // Fail closed: a missing secret in prod must not let unsigned webhooks add credits.
    log.error('[PolarWebhook] POLAR_WEBHOOK_SECRET not set in production — rejecting webhook');
    return res.status(503).json({ error: 'Webhook verification not configured' });
  } else {
    log.warn('[PolarWebhook] No POLAR_WEBHOOK_SECRET set — accepting unsigned webhook (dev only)');
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const type = event.type || event.event;
  const data = event.data || event;

  log.info('[PolarWebhook] Received:', { type, id: data?.id });

  try {
    switch (type) {
      case 'subscription.created':
      case 'subscription.active': {
        // Subscriptions are not sold (pay as you go with credits only). A subscription event changes nothing.
        log.warn('[PolarWebhook] subscription event ignored: subscriptions are not offered', { type, id: data?.id });
        break;
        // eslint-disable-next-line no-unreachable
        const userId = data.metadata?.user_id;
        const customerId = data.customer_id || data.customer?.id;
        const subscriptionId = data.id;

        if (userId) {
          // Update user plan
          await db.query(
            `UPDATE users SET plan = 'enterprise', updated_at = NOW() WHERE id = $1 OR cognito_username = $1`,
            [userId]
          );

          // Store subscription record
          await db.query(`
            CREATE TABLE IF NOT EXISTS user_subscriptions (
              id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
              user_id TEXT NOT NULL,
              polar_subscription_id TEXT,
              polar_customer_id TEXT,
              status TEXT DEFAULT 'active',
              plan TEXT DEFAULT 'enterprise',
              started_at TIMESTAMPTZ DEFAULT NOW(),
              ended_at TIMESTAMPTZ,
              cancel_at_period_end BOOLEAN DEFAULT false,
              created_at TIMESTAMPTZ DEFAULT NOW()
            )
          `).catch(() => {}); // Table may already exist

          await db.query(`
            INSERT INTO user_subscriptions (user_id, polar_subscription_id, polar_customer_id, status, plan)
            VALUES ($1, $2, $3, 'active', 'enterprise')
            ON CONFLICT ON CONSTRAINT user_subscriptions_pkey DO NOTHING
          `, [userId, subscriptionId, customerId]).catch(() => {
            // If PK conflict, try upsert on user_id
            db.query(`
              INSERT INTO user_subscriptions (user_id, polar_subscription_id, polar_customer_id, status, plan)
              VALUES ($1, $2, $3, 'active', 'enterprise')
              ON CONFLICT (user_id) DO UPDATE SET
                polar_subscription_id = EXCLUDED.polar_subscription_id,
                polar_customer_id = EXCLUDED.polar_customer_id,
                status = 'active',
                plan = 'enterprise',
                started_at = NOW()
            `, [userId, subscriptionId, customerId]).catch(() => {});
          });

          log.info('[PolarWebhook] User upgraded to enterprise:', { userId, subscriptionId });
        }
        break;
      }

      case 'subscription.canceled':
      case 'subscription.revoked': {
        const userId = data.metadata?.user_id;
        if (userId) {
          // Don't immediately downgrade — mark cancel_at_period_end
          await db.query(
            `UPDATE user_subscriptions SET cancel_at_period_end = true, status = 'canceling'
             WHERE user_id = $1 AND status = 'active'`,
            [userId]
          );
          log.info('[PolarWebhook] Subscription canceling at period end:', { userId });
        }
        break;
      }

      case 'subscription.ended': {
        // Subscription period ended — downgrade to free
        const userId = data.metadata?.user_id;
        if (userId) {
          await db.query(
            `UPDATE users SET plan = 'free', updated_at = NOW() WHERE id = $1 OR cognito_username = $1`,
            [userId]
          );
          await db.query(
            `UPDATE user_subscriptions SET status = 'ended', ended_at = NOW()
             WHERE user_id = $1 AND status IN ('active', 'canceling')`,
            [userId]
          );
          log.info('[PolarWebhook] User downgraded to free:', { userId });
        }
        break;
      }

      case 'order.created': {
        // Credit topup via Polar checkout
        const amount = data.amount || data.total_amount; // in cents
        const userId = data.metadata?.user_id || data.customer_metadata?.user_id;
        const productId = data.product_id || data.product?.id;
        const checkoutId = data.checkout_id || data.id;
        const creditProductId = '574722ee-80eb-4e9b-864e-261527dff609';

        if (userId && amount) {
          const cents = typeof amount === 'number' ? amount : parseInt(amount) || 0;
          if (cents > 0) {
            try {
              const creditService = require('../services/creditService');
              const result = await creditService.addCredits(userId, cents, {
                polarCheckoutId: checkoutId,
                description: `Polar topup $${(cents / 100).toFixed(2)}`,
              });
              log.info('[PolarWebhook] Credits added:', { userId, cents, bonus: result.bonus_cents, balance: result.balance_cents });
            } catch (e) {
              log.error('[PolarWebhook] Credit add failed:', e.message);
            }
          }
        } else {
          log.info('[PolarWebhook] Order without user_id:', { amount, productId });
        }
        break;
      }

      default:
        log.info('[PolarWebhook] Unhandled event type:', type);
    }
  } catch (err) {
    log.error('[PolarWebhook] Processing error:', err.message);
  }

  // Always return 200 to Polar (they retry on non-2xx)
  res.json({ received: true });
});

module.exports = router;
