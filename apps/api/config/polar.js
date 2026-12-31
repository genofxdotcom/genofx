/**
 * Polar.sh Billing Integration
 *
 * Product IDs — manage these in the Polar dashboard, not in code.
 * These IDs are set via env vars; defaults are the current production IDs.
 */

const POLAR_CONFIG = {
  apiKey: process.env.POLAR_API_KEY,
  organizationId: process.env.POLAR_ORGANIZATION_ID,
  webhookSecret: process.env.POLAR_WEBHOOK_SECRET,
  baseUrl: process.env.POLAR_BASE_URL || 'https://api.polar.sh/v1',
  // Product & meter IDs (set in Polar dashboard, reference here via env)
  productId: process.env.POLAR_PRODUCT_ID || 'b89859fb-69df-41a7-a494-f384ac5fb65e',
  storageMeterId: process.env.POLAR_METER_STORAGE_GB || '51f6575d-2628-4f7d-9b5d-ce150e8a6568',
  computeMeterId: process.env.POLAR_METER_COMPUTE_UNITS || '527611fc-dee9-41eb-b692-dce55898cc89',
};

async function createCheckout(email, userId, productId) {
  const successUrl = `${process.env.FRONTEND_URL || 'https://dash.genofx.com'}/checkout/callback?success=true`;
  const cancelUrl  = `${process.env.FRONTEND_URL || 'https://dash.genofx.com'}/checkout/callback?cancelled=true`;

  // Polar v1 API: POST /v1/checkouts/ (trailing slash required)
  // Body uses `products: [id]` array, NOT product_id string
  const response = await fetch(`${POLAR_CONFIG.baseUrl}/checkouts/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${POLAR_CONFIG.apiKey}` },
    body: JSON.stringify({
      products: [productId || POLAR_CONFIG.productId],
      customer_email: email || undefined,
      metadata: { user_id: String(userId) },
      success_url: successUrl,
      cancel_url: cancelUrl,
      allow_discount_codes: true,
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    console.error('[Polar] Checkout API error:', response.status, body);
    throw new Error(`Polar checkout failed: ${response.status} ${body}`);
  }
  const data = await response.json();
  // Polar returns { url: "https://checkout.polar.sh/..." }
  console.log('[Polar] Checkout created:', data.id, '→', data.url);
  return data;
}

async function getOrderHistory(customerId) {
  if (!customerId) return [];
  try {
    const response = await fetch(`${POLAR_CONFIG.baseUrl}/orders?customer_id=${customerId}&limit=20`, {
      headers: { Authorization: `Bearer ${POLAR_CONFIG.apiKey}` },
    });
    if (!response.ok) return [];
    const data = await response.json();
    return data.items || data.results || [];
  } catch { return []; }
}

async function verifyWebhook(payload, signature) {
  const crypto = require('crypto');
  const expected = crypto
    .createHmac('sha256', POLAR_CONFIG.webhookSecret)
    .update(typeof payload === 'string' ? payload : JSON.stringify(payload))
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

async function getSubscription(subscriptionId) {
  const response = await fetch(`${POLAR_CONFIG.baseUrl}/subscriptions/${subscriptionId}`, {
    headers: { Authorization: `Bearer ${POLAR_CONFIG.apiKey}` },
  });
  if (!response.ok) throw new Error(`Failed to get subscription: ${response.status}`);
  return response.json();
}

/**
 * Report metered usage to Polar.
 * type: 'compute_units' | 'storage_gb'
 */
async function reportUsage(customerId, type, units) {
  const meterId = type === 'storage_gb'
    ? POLAR_CONFIG.storageMeterId
    : POLAR_CONFIG.computeMeterId;

  const response = await fetch(`${POLAR_CONFIG.baseUrl}/meters/${meterId}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${POLAR_CONFIG.apiKey}` },
    body: JSON.stringify({ customer_id: customerId, value: units }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Polar usage report failed: ${response.status} ${body}`);
  }
  return response.json();
}

function validateConfig() {
  const required = ['POLAR_API_KEY', 'POLAR_ORGANIZATION_ID', 'POLAR_WEBHOOK_SECRET'];
  const missing = required.filter(key => !process.env[key]);
  if (missing.length > 0) console.warn('[Polar] Missing env vars:', missing.join(', '));
  return missing.length === 0;
}

module.exports = { POLAR_CONFIG, createCheckout, getOrderHistory, verifyWebhook, getSubscription, reportUsage, validateConfig };
