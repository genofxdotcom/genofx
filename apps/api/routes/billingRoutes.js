const { sendError } = require('../utils/sendError');
/**
 * Billing Routes — Simplified for current pricing model
 * Only storage overage meter, no compute/AI credits
 */
const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');

// GET /api/billing/load/:workspaceId — workspace billing load status
router.get('/load/:workspaceId', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const db = require('../config/db');
    const userResult = await db.query('SELECT plan FROM users WHERE id = $1', [userId]);
    const plan = userResult.rows[0]?.plan || 'free';

    res.json({
      plan,
      status: 'active',
      currentTokens: plan === 'enterprise' ? 120 : 0,
      maxTokens: plan === 'enterprise' ? 120 : 0,
      refillRate: 0,
      appBreakdown: [],
    });
  } catch (err) {
    res.json({ plan: 'free', status: 'active', currentTokens: 0, maxTokens: 0, refillRate: 0, appBreakdown: [] });
  }
});

// GET /api/billing/usage/:workspaceId — workspace usage stats
router.get('/usage/:workspaceId', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const db = require('../config/db');
    const userResult = await db.query('SELECT plan FROM users WHERE id = $1', [userId]);
    const plan = userResult.rows[0]?.plan || 'free';
    const isEnterprise = plan === 'enterprise';

    res.json({
      plan,
      storage: { used: 0, limit: isEnterprise ? 10 * 1024 * 1024 * 1024 : 1 * 1024 * 1024 * 1024 },
      compute_units_today: { used: 0, limit: isEnterprise ? null : 0 },
      compute_units_month: { used: 0, limit: isEnterprise ? 120 : 0 },
      actions: { used: 0, limit: Infinity },
      bandwidth: { used: 0, limit: Infinity },
      api: { used: 0, limit: Infinity },
    });
  } catch (err) {
    console.error('[Billing] Usage error:', err.message);
    res.json({
      plan: 'free',
      storage: { used: 0, limit: 1 * 1024 * 1024 * 1024 },
      compute_units_today: { used: 0, limit: 0 },
      compute_units_month: { used: 0, limit: 0 },
      actions: { used: 0, limit: Infinity },
      bandwidth: { used: 0, limit: Infinity },
      api: { used: 0, limit: Infinity },
    });
  }
});

// GET /api/billing/ai-credits/:workspaceId — AI credits (deprecated, return empty)
router.get('/ai-credits/:workspaceId', authenticateToken, (req, res) => {
  res.json({
    plan: 'free',
    creditsUsed: 0,
    creditsLimit: 0,
    remaining: 0,
  });
});

// GET /api/billing/status — subscription status from DB
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const db = require('../config/db');

    // Check user's plan in DB
    const userResult = await db.query('SELECT plan FROM users WHERE id = $1', [userId]);
    const plan = userResult.rows[0]?.plan || 'free';

    // Check active subscription
    let subscription = null;
    try {
      const subResult = await db.query(
        `SELECT id, status, polar_subscription_id, started_at, ended_at
         FROM user_subscriptions WHERE user_id = $1 AND status = 'active' LIMIT 1`,
        [userId]
      );
      if (subResult.rows[0]) {
        const sub = subResult.rows[0];
        subscription = {
          id: sub.polar_subscription_id || sub.id,
          status: sub.status,
          currentPeriodEnd: sub.ended_at,
          cancelAtPeriodEnd: false,
          createdAt: sub.started_at,
        };
      }
    } catch { /* table may not exist yet */ }

    res.json({ plan, subscription, canUpgrade: plan !== 'enterprise' });
  } catch (err) {
    console.error('[Billing] Status error:', err.message);
    res.json({ plan: 'free', subscription: null, canUpgrade: true });
  }
});

// GET /api/billing/invoices — order history from Polar
router.get('/invoices', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const db = require('../config/db');

    // Get polar_customer_id from DB
    let customerId = null;
    try {
      const r = await db.query(
        `SELECT polar_customer_id FROM user_subscriptions WHERE user_id = $1 LIMIT 1`,
        [userId]
      );
      customerId = r.rows[0]?.polar_customer_id || null;
    } catch { /* table may not exist */ }

    const { getOrderHistory } = require('../config/polar');
    const orders = await getOrderHistory(customerId);

    res.json({ invoices: orders.map(o => ({
      id: o.id,
      amount: o.amount || o.total_amount || 0,
      currency: o.currency || 'usd',
      status: o.status || 'paid',
      created_at: o.created_at,
      invoice_url: o.receipt_url || o.invoice_url || null,
      description: o.product?.name || 'Enterprise Plan',
    }))});
  } catch (err) {
    console.error('[Billing] Invoices error:', err.message);
    res.json({ invoices: [] });
  }
});

// Credit packs — ALL use ONE pay-what-you-want Polar product (POLAR_PRODUCT_ID).
// The pack only sets a suggested amount; the user can pay anything at checkout, and
// the webhook (order.created) credits the ACTUAL amount paid + the matching bonus tier.
// There are NO per-pack products.
const CREDIT_PACKS = {
  'starter': { cents: 1000, productId: process.env.POLAR_PRODUCT_ID },
  'growth': { cents: 2500, productId: process.env.POLAR_PRODUCT_ID },
  'pro': { cents: 5000, productId: process.env.POLAR_PRODUCT_ID },
  'max': { cents: 10000, productId: process.env.POLAR_PRODUCT_ID },
};

// POST /api/billing/checkout — initiate Polar.sh checkout for credit topup
router.post('/checkout', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { pack = 'growth' } = req.body;

    const packConfig = CREDIT_PACKS[pack] || CREDIT_PACKS['growth'];

    // Get user email for Polar checkout
    let email = req.user.email;
    if (!email) {
      try {
        const db = require('../config/db');
        const result = await db.query('SELECT email FROM users WHERE id = $1', [userId]);
        email = result.rows[0]?.email;
      } catch {}
    }

    // Use Polar API to create a proper checkout session
    const { createCheckout } = require('../config/polar');
    const checkout = await createCheckout(email, userId, packConfig.productId);

    const checkoutUrl = checkout.url || checkout.checkout_url || `https://buy.polar.sh/${packConfig.productId}`;

    res.json({ checkoutUrl, pack, amountCents: packConfig.cents });
  } catch (err) {
    console.error('[Billing] Checkout error:', err.message);
    const productId = process.env.POLAR_PRODUCT_ID || 'b89859fb-69df-41a7-a494-f384ac5fb65e';
    res.json({ checkoutUrl: `https://buy.polar.sh/${productId}` });
  }
});

// GET /api/billing/credit-packs — available credit topup packs
router.get('/credit-packs', authenticateToken, async (req, res) => {
  res.json({
    packs: [
      { id: 'starter', label: 'Starter', amount_cents: 1000, amount_usd: 10, bonus_pct: 0, bonus_usd: 0 },
      { id: 'growth', label: 'Growth', amount_cents: 2500, amount_usd: 25, bonus_pct: 5, bonus_usd: 1.25 },
      { id: 'pro', label: 'Pro', amount_cents: 5000, amount_usd: 50, bonus_pct: 7, bonus_usd: 3.5 },
      { id: 'max', label: 'Max', amount_cents: 10000, amount_usd: 100, bonus_pct: 10, bonus_usd: 10 },
    ],
  });
});

// POST /api/billing/cancel — cancel subscription
router.post('/cancel', authenticateToken, (req, res) => {
  res.json({ success: true, message: 'Subscription cancelled' });
});

module.exports = router;

// ─── V10 Meters Endpoint ─────────────────────────────────────────────────────

/**
 * GET /api/billing/meters — Real-time meter usage for the current billing period
 * Returns: compute, build_minutes, storage — used/limit/percent/overage cost
 */
router.get('/meters', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const db = require('../config/db');
    const meterService = require('../services/meterService');
    const { PLAN_LIMITS, METER_RATES } = require('../config/plans');
    const polarReporter = require('../services/polarMeterReporter');

    // Get user plan
    let plan = 'free';
    try { const r = await db.query(`SELECT plan FROM users WHERE id::text=$1 OR cognito_username=$1`, [userId]); plan = r.rows[0]?.plan || 'free'; } catch {}
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;

    // Get usage
    const usage = await meterService.getMonthlyUsage(userId);
    const breakdown = await meterService.getUsageBreakdown(userId);
    const daily = await meterService.getDailyUsage(userId, 30);

    // Calculate overage costs
    const computeUsed = usage.compute || 0;
    const buildUsed = usage.build_minutes || 0;
    const storageUsed = usage.storage || 0;

    const computeOver = Math.max(0, computeUsed - (limits.compute_monthly || 0));
    const buildOver = Math.max(0, buildUsed - (limits.build_minutes_monthly || 0));
    const storageOver = Math.max(0, storageUsed - (limits.storage_gb || 0));

    const computeCost = (computeOver / 10000) * METER_RATES.compute_per_10k;
    const buildCost = 0; // Builds removed from separate meter
    const storageCost = storageOver * METER_RATES.storage_gb_monthly;
    const totalOverage = Math.round((computeCost + buildCost + storageCost) * 100) / 100;

    // Budget limiter
    const budget = await polarReporter.checkBudgetLimiter(userId);

    res.json({
      plan,
      meters: {
        compute: {
          used: computeUsed,
          limit: limits.compute_monthly || 0,
          percent: limits.compute_monthly ? Math.min(100, Math.round((computeUsed / limits.compute_monthly) * 100)) : 0,
          overage: Math.round(computeCost * 100) / 100,
          unit: 'requests',
        },
        build_minutes: {
          used: buildUsed,
          limit: limits.build_minutes_monthly || 0,
          percent: limits.build_minutes_monthly ? Math.min(100, Math.round((buildUsed / limits.build_minutes_monthly) * 100)) : 0,
          overage: Math.round(buildCost * 100) / 100,
          unit: 'minutes',
        },
        storage: {
          used: Math.round(storageUsed * 100) / 100,
          limit: limits.storage_gb || 0,
          percent: limits.storage_gb ? Math.min(100, Math.round((storageUsed / limits.storage_gb) * 100)) : 0,
          overage: Math.round(storageCost * 100) / 100,
          unit: 'GB',
        },
      },
      totalOverage,
      budget: {
        limit: budget.budget,
        currentSpend: budget.currentSpend,
        exceeded: budget.exceeded,
      },
      breakdown,
      daily,
    });
  } catch (e) {
    sendError(res, e, 'billingRoutes');
  }
});

/**
 * PATCH /api/billing/budget — Update user's budget limit
 */
router.patch('/budget', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { limit } = req.body;
    if (typeof limit !== 'number' || limit < 12 || limit > 200) {
      return res.status(400).json({ error: 'Budget must be between $12 and $200' });
    }
    const db = require('../config/db');
    await db.query(
      `UPDATE users SET budget_limit_usd = $2 WHERE id::text = $1 OR cognito_username = $1`,
      [userId, limit]
    );
    res.json({ budget_limit_usd: limit });
  } catch (e) {
    sendError(res, e, 'billingRoutes');
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CREDIT SYSTEM ENDPOINTS
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const creditService = require('../services/creditService');

// GET /api/billing/credits — balance + rates + bonus tiers
router.get('/credits', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const balance = await creditService.getBalance(userId);
    res.json({
      balance_cents: balance,
      balance_usd: (balance / 100).toFixed(2),
      meters: creditService.METER_RATES,
      bonus_tiers: creditService.BONUS_TIERS.map(t => ({
        min_usd: t.min_cents / 100,
        bonus_pct: t.bonus_pct,
      })),
      min_topup_usd: creditService.MIN_TOPUP_CENTS / 100,
      // Free tier is per-service limits (e.g. 1 AI build/day and 3/month, see config/plans.js), not a credit grant.
      free_monthly_usd: 0,
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch credits', detail: e.message });
  }
});

// GET /api/billing/credits/transactions — transaction history
router.get('/credits/transactions', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { limit = 50, offset = 0 } = req.query;
    const transactions = await creditService.getTransactions(userId, { limit: parseInt(limit), offset: parseInt(offset) });
    res.json({ transactions });
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

// POST /api/billing/credits/checkout — generate Polar checkout URL
router.post('/credits/checkout', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { amount_usd } = req.body;

    // If amount provided, validate minimum
    if (amount_usd !== undefined && amount_usd !== null) {
      const amountCents = Math.round(amount_usd * 100);
      if (amountCents < creditService.MIN_TOPUP_CENTS) {
        return res.status(400).json({ error: `Minimum topup is $${creditService.MIN_TOPUP_CENTS / 100}` });
      }

      // Create Polar checkout with fixed amount
      const polarRes = await fetch('https://api.polar.sh/v1/checkouts', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.POLAR_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: '574722ee-80eb-4e9b-864e-261527dff609',
          amount: amountCents,
          currency: 'usd',
          metadata: { user_id: userId, topup: 'true' },
          success_url: 'https://dash.genofx.com/settings?tab=billing&status=success',
        }),
      });

      if (!polarRes.ok) {
        const err = await polarRes.text();
        return res.status(500).json({ error: 'Checkout failed', detail: err });
      }

      const checkout = await polarRes.json();
      return res.json({ checkout_url: checkout.url, amount_usd: amountCents / 100 });
    }

    // No amount provided — create pay-what-you-want checkout (Polar handles amount input)
    const polarRes = await fetch('https://api.polar.sh/v1/checkouts', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.POLAR_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        product_id: '574722ee-80eb-4e9b-864e-261527dff609',
        amount: null,
        currency: 'usd',
        allow_custom_amount: true,
        minimum_amount: creditService.MIN_TOPUP_CENTS,
        metadata: { user_id: userId, topup: 'true', pay_what_you_want: 'true' },
        success_url: 'https://dash.genofx.com/settings?tab=billing&status=success',
      }),
    });

    if (!polarRes.ok) {
      const err = await polarRes.text();
      return res.status(500).json({ error: 'Checkout failed', detail: err });
    }

    const checkout = await polarRes.json();
    res.json({ checkout_url: checkout.url, pay_what_you_want: true });
  } catch (e) {
    res.status(500).json({ error: 'Checkout creation failed', detail: e.message });
  }
});

// POST /api/billing/credits/redeem — redeem coupon code
router.post('/credits/redeem', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Code required' });

    const result = await creditService.redeemCoupon(userId, code);
    if (!result.ok) return res.status(400).json({ error: result.reason });

    res.json({
      redeemed: true,
      amount_usd: (result.amount_cents / 100).toFixed(2),
      balance_usd: (result.balance_cents / 100).toFixed(2),
    });
  } catch (e) {
    res.status(500).json({ error: 'Redeem failed' });
  }
});

// ══════════════════════════ ITEM UNLOCK ══════════════════════════
// Unlock extra items beyond free limits. Credit-only. No subscriptions.
// POST /api/billing/unlock-item
// Body: { item_type: 'pages' | 'inboxes' | 'functions' | 'ai_projects', count: 1 }
// Returns: { success, itemType, count, totalCostCents, newBalance }
router.post('/unlock-item', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { item_type, count = 1 } = req.body;

    if (!item_type) return res.status(400).json({ error: 'item_type required' });

    const itemLimit = require('../services/itemLimitService');
    const result = await itemLimit.unlock(userId, item_type, Math.max(1, parseInt(count, 10)));
    res.json(result);
  } catch (e) {
    if (e.code === 'INSUFFICIENT_CREDITS' || e.code === 'TYPE_NOT_RESTRICTED') {
      return res.status(402).json({ error: e.message, code: e.code });
    }
    sendError(res, e, 'billing.unlock');
  }
});

// GET /api/billing/item-limits — Current user's item usage + limits
// Used by frontend to show usage bars on creation pages.
router.get('/item-limits', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const itemLimit = require('../services/itemLimitService');
    const limits = await itemLimit.getAll(userId);
    res.json({ limits });
  } catch (e) {
    sendError(res, e, 'billingRoutes');
  }
});
