/**
 * Polar control for the owner console (read-only for now): products and prices, recent orders, revenue.
 * Uses POLAR_API_KEY on the server only. Refunds and price changes are not here yet (money actions need a test first).
 */
const BASE = process.env.POLAR_BASE_URL || 'https://api.polar.sh/v1';

async function polar(path) {
  const token = process.env.POLAR_API_KEY;
  if (!token) throw Object.assign(new Error('POLAR_API_KEY is not set'), { code: 'polar_not_configured' });
  const r = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`polar ${path} ${r.status}`);
  return r.json();
}

async function overview() {
  const [products, orders] = await Promise.all([
    polar('/products/?limit=100'),
    polar('/orders/?limit=50'),
  ]);
  const since = Date.now() - 30 * 86400000;
  const recent = (orders.items || []).filter((o) => new Date(o.created_at).getTime() >= since);
  const paid = recent.filter((o) => o.status === 'paid' || o.paid);
  const sum = (xs, f) => xs.reduce((a, x) => a + (f(x) || 0), 0);
  return {
    // archived products are old price points and are left out; the one in use is listed
    products: (products.items || []).filter((p) => !p.is_archived).map((p) => ({
      id: p.id, name: p.name, is_recurring: p.is_recurring, archived: p.is_archived,
      prices: (p.prices || []).map((pr) => ({ id: pr.id, amount_type: pr.amount_type, price_amount: pr.price_amount, currency: pr.price_currency, recurring: pr.recurring_interval || null })),
    })),
    last_30_days: {
      orders: recent.length,
      paid_orders: paid.length,
      gross_usd: sum(paid, (o) => o.total_amount) / 100,
      refunded_usd: sum(recent, (o) => o.refunded_amount) / 100,
      platform_fees_usd: sum(paid, (o) => o.platform_fee_amount) / 100,
    },
    recent_orders: (orders.items || []).slice(0, 20).map((o) => ({
      id: o.id, created_at: o.created_at, product: o.product && o.product.name, status: o.status,
      total_usd: (o.total_amount || 0) / 100, refunded_usd: (o.refunded_amount || 0) / 100, billing_reason: o.billing_reason,
      customer: o.customer && (o.customer.email || o.customer.name),
    })),
  };
}

module.exports = { overview };
