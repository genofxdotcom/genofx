/**
 * Checkout Service - Polar.sh Checkout Session Creation
 * 
 * Handles creating checkout sessions for Enterprise plan upgrades
 * and processing successful checkout completions.
 * 
 * Uses Polar.sh API to create hosted checkout sessions, then updates
 * workspace subscription tier on successful payment.
 * 
 * Environment variables:
 * - POLAR_API_KEY: API key for Polar.sh authentication
 * - POLAR_PRODUCT_ENTERPRISE: Product ID for the Enterprise plan
 * - POLAR_BASE_URL: Base URL for Polar.sh API (default: https://api.polar.sh/v1)
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// Polar.sh configuration
const POLAR_API_KEY = process.env.POLAR_API_KEY || '';
const POLAR_PRODUCT_ENTERPRISE = process.env.POLAR_PRODUCT_ENTERPRISE || '';
const POLAR_BASE_URL = process.env.POLAR_BASE_URL || 'https://api.polar.sh/v1';
const CHECKOUT_SUCCESS_URL = process.env.CHECKOUT_SUCCESS_URL || 'https://dash.genofx.com/api/os/billing/checkout/success';

/**
 * Make authenticated request to Polar.sh API
 * @param {string} method - HTTP method
 * @param {string} path - API path
 * @param {Object|null} body - Request body
 * @returns {Object} Response data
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
    log.error('[CheckoutService] Polar API request failed', {
      method, path, error: error.message
    });
    throw error;
  }
}

/**
 * Create a Polar.sh checkout session for Enterprise plan upgrade
 * @param {string|number} workspaceId - The workspace being upgraded
 * @param {string} email - User's email for the checkout
 * @returns {Object} { checkoutUrl, sessionId }
 */
async function createCheckoutSession(workspaceId, email) {
  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!email) throw new Error('Email is required');

  if (!POLAR_API_KEY) {
    throw new Error('Polar.sh API key is not configured');
  }

  if (!POLAR_PRODUCT_ENTERPRISE) {
    throw new Error('Polar.sh Enterprise product ID is not configured');
  }

  try {
    log.info('[CheckoutService] Creating checkout session', { workspaceId, email });

    // Create checkout session via Polar.sh API
    const checkout = await polarRequest('POST', '/checkouts', {
      product_id: POLAR_PRODUCT_ENTERPRISE,
      customer_email: email,
      success_url: `${CHECKOUT_SUCCESS_URL}?session_id={CHECKOUT_SESSION_ID}&workspace_id=${workspaceId}`,
      metadata: {
        workspaceId: String(workspaceId),
        platform: 'genofx-cloud-os'
      }
    });

    log.info('[CheckoutService] Checkout session created', {
      workspaceId,
      sessionId: checkout.id,
      checkoutUrl: checkout.url
    });

    return {
      checkoutUrl: checkout.url,
      sessionId: checkout.id
    };
  } catch (error) {
    log.error('[CheckoutService] Failed to create checkout session', {
      workspaceId, email, error: error.message
    });
    throw error;
  }
}

/**
 * Handle successful checkout - verify payment and update workspace tier
 * @param {string|number} workspaceId - The workspace that was upgraded
 * @param {string} polarSessionId - The Polar.sh checkout session ID
 * @returns {Object} { success, tier, workspaceId }
 */
async function handleCheckoutSuccess(workspaceId, polarSessionId) {
  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!polarSessionId) throw new Error('Polar session ID is required');

  try {
    log.info('[CheckoutService] Handling checkout success', { workspaceId, polarSessionId });

    // Verify the checkout session with Polar.sh
    let checkoutSession;
    try {
      checkoutSession = await polarRequest('GET', `/checkouts/${polarSessionId}`);
    } catch (verifyError) {
      log.warn('[CheckoutService] Could not verify session with Polar, proceeding with local update', {
        workspaceId, polarSessionId, error: verifyError.message
      });
    }

    // If we could verify, check status
    if (checkoutSession && checkoutSession.status !== 'succeeded' && checkoutSession.status !== 'completed') {
      throw new Error(`Checkout session not completed. Status: ${checkoutSession.status}`);
    }

    // Update or insert workspace subscription to enterprise tier
    const subscriptionResult = await db.query(
      `INSERT INTO workspace_subscriptions (workspace_id, tier, polar_subscription_id, status, started_at)
       VALUES ($1, 'enterprise', $2, 'active', NOW())
       ON CONFLICT (workspace_id, status)
       DO UPDATE SET 
         tier = 'enterprise',
         polar_subscription_id = $2,
         updated_at = NOW()
       RETURNING *`,
      [workspaceId, polarSessionId]
    );

    // Subscriptions are not sold: no plan change here (pay as you go, credits only)
    try {
      if (false) await db.query(
        `UPDATE workspaces SET plan = 'enterprise' WHERE id = $1`,
        [workspaceId]
      );
    } catch (updateError) {
      // Non-critical - workspace table might not have plan column yet
      log.debug('[CheckoutService] Could not update workspaces.plan column', {
        workspaceId, error: updateError.message
      });
    }

    log.info('[CheckoutService] Workspace upgraded to enterprise', {
      workspaceId,
      polarSessionId,
      subscriptionId: subscriptionResult.rows[0]?.id
    });

    return {
      success: true,
      tier: 'enterprise',
      workspaceId,
      subscriptionId: subscriptionResult.rows[0]?.id
    };
  } catch (error) {
    log.error('[CheckoutService] Failed to handle checkout success', {
      workspaceId, polarSessionId, error: error.message
    });
    throw error;
  }
}

module.exports = {
  createCheckoutSession,
  handleCheckoutSuccess
};
