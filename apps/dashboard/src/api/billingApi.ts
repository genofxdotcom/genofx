/**
 * Billing API Client
 * Polar.sh Enterprise checkout, subscription status, and cancellation.
 */

import CONFIG from '@/config/env';

type Plan = 'free' | 'enterprise';

export interface BillingStatus {
  plan: Plan;
  status: string | null;
  subscription: {
    id: string;
    status: string;
    currentPeriodEnd: string;
    cancelAtPeriodEnd: boolean;
    createdAt: string;
  } | null;
}

export interface CheckoutResponse {
  checkoutUrl: string;
}

/**
 * Get auth headers with JWT token
 */
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('genofx:token');
  const accessToken = localStorage.getItem('genofx:accessToken');
  const sessionId = localStorage.getItem('genofx:sessionId');

  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(accessToken ? { 'x-access-token': accessToken } : {}),
    ...(sessionId ? { 'x-session-id': sessionId } : {}),
  };
}

/**
 * Build API URL
 */
function buildUrl(path: string): string {
  if (CONFIG.IS_DEV && path.startsWith('/api')) {
    return path;
  }
  return `${CONFIG.API_BASE}${path}`;
}

/**
 * Create a Polar.sh checkout session for credit topup.
 * @param packId 'starter' | 'growth' | 'pro' | 'max' (default: 'growth')
 */
export async function createCheckout(packId: string = 'growth'): Promise<CheckoutResponse> {
  const url = buildUrl('/api/billing/checkout');

  // A network failure (offline, a dropped connection, a blocked request) reaches here as "Failed to fetch".
  // Say what happened and what to do, instead of the browser's wording.
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ pack: packId }),
    });
  } catch {
    throw new Error('Could not reach GenofX to start the payment. Check your connection, then try again.');
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error || `Checkout failed (${response.status})`);
  }

  return response.json();
}

/**
 * Get available credit topup packs.
 */
export async function getCreditPacks(): Promise<{ packs: { id: string; label: string; amount_cents: number; amount_usd: number; bonus_pct: number; bonus_usd: number }[] }> {
  const url = buildUrl('/api/billing/credit-packs');

  const response = await fetch(url, {
    headers: getAuthHeaders(),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error || `Failed to load credit packs (${response.status})`);
  }

  return response.json();
}

/**
 * Get current billing/subscription status.
 */
export async function getBillingStatus(): Promise<BillingStatus> {
  const url = buildUrl('/api/billing/status');

  const response = await fetch(url, {
    headers: getAuthHeaders(),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error || `Status check failed (${response.status})`);
  }

  return response.json();
}

/**
 * Cancel the active Enterprise subscription.
 */
export async function cancelSubscription(): Promise<{ success: boolean; message: string }> {
  const url = buildUrl('/api/billing/cancel');

  const response = await fetch(url, {
    method: 'POST',
    headers: getAuthHeaders(),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.error || `Cancel failed (${response.status})`);
  }

  return response.json();
}

// Legacy exports for backward compatibility
type SubscriptionTier = Plan;
interface CheckoutSession { checkoutUrl: string; sessionId: string; expiresAt: string; }
interface UsageMetrics { date: string; computeHours: number; storageGb: number; adImpressions: number; costs: { baseCost: number; computeOverage: number; storageOverage: number; totalCost: number; }; }
interface TierInfo { tier: SubscriptionTier; status: string; limits: { computeHoursPerDay: number; storageGb: number; adSupported: boolean; }; createdAt: string; updatedAt: string; }

async function getTierInfo(workspaceId: string): Promise<TierInfo> {
  const status = await getBillingStatus();
  return {
    tier: status.plan,
    status: status.status || 'active',
    limits: {
      computeHoursPerDay: status.plan === 'enterprise' ? 10 : 2,
      storageGb: status.plan === 'enterprise' ? 25 : 5,
      adSupported: status.plan === 'free',
    },
    createdAt: status.subscription?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function getUsageMetrics(workspaceId: string): Promise<UsageMetrics> {
  return {
    date: new Date().toISOString(),
    computeHours: 0,
    storageGb: 0,
    adImpressions: 0,
    costs: { baseCost: 0, computeOverage: 0, storageOverage: 0, totalCost: 0 },
  };
}

async function createCheckoutSession(workspaceId: string, email: string): Promise<CheckoutSession> {
  const result = await createCheckout();
  return { checkoutUrl: result.checkoutUrl, sessionId: '', expiresAt: '' };
}

async function getInvoiceHistory(workspaceId: string): Promise<never[]> { return []; }
async function upgradeTier(workspaceId: string): Promise<void> { await createCheckout(); }
async function downgradeTier(workspaceId: string): Promise<void> { await cancelSubscription(); }
