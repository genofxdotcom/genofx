/**
 * Item Limit Service — Credit-Only Item Gates
 *
 * GenofX has NO traditional subscription plans. Users load credits and pay per-use.
 * This module enforces per-item creation limits. Users get FREE items, then pay
 * to unlock more via one-time credit deduction.
 *
 * ═════════════════════ CREDIT-ONLY PRICING ════════════════════════
 * Pages:        10 free  → $1.00 per extra  (100 cents)
 * Functions:    50 free  → $0.20 per extra  (20 cents)
 * Databases:    UNLIMITED (uses storage quota, no item gate)
 * AI Projects:  10 free  → $1.00 per extra  (100 cents)
 * ∗ Hosting:    Uses separate monthly billing cron (deducts from credits)
 * ∗ Storage:    Monthly overage from credits (no item gate)
 * ═══════════════════════════════════════════════════════════════════
 *
 * When adding a new service or item type, update:
 *   1. This module's DEFAULTS and PRICES
 *   2. RESTRICTED_TYPES list
 *   3. Frontend creation flows (show limit bar + unlock button)
 *   4. lumina/public/pricing.txt (user-facing docs)
 *
 * DO NOT ADD SUBSCRIPTION TIERS. All limits are enforced from this module.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

const DEFAULTS = {
  pages: 10,
  functions: 100,       // raised from 50: avoid the "too cheap to matter" trap — be generous on the free tier
  hosting: 1,           // 1 free hosted app slot; unlock more permanently with a one-time credit payment
  ai_projects: -1,      // UNLIMITED — AI projects are just conversations; deployed artifacts follow their own limits
  databases: -1,        // -1 = unlimited (uses storage quota)
};

const PRICES = {
  pages: 100,           // cents per item
  functions: 50,        // raised from 20c: a non-trivial price avoids false-traction / abuse signups
  hosting: 150,         // $1.50 one-time to permanently raise the hosted-app slot count by 1
};

// Types that must be checked before creation
const RESTRICTED_TYPES = ['pages', 'functions', 'hosting'];

/**
 * Check if user can create another item of type.
 * Returns { allowed, current, free, unlocked, total, remaining, price, canUnlock }
 */
async function check(userId, type) {
  if (!RESTRICTED_TYPES.includes(type)) {
    return { allowed: true, current: 0, free: 0, unlocked: 0, total: -1, remaining: -1, price: 0, canUnlock: false };
  }

  const free = DEFAULTS[type] || 0;
  const price = PRICES[type] || 100;

  // Resolve BOTH id forms. user_* tables store user_id as either the numeric users.id ("5")
  // OR the cognito_username UUID — sometimes both for the same person. Matching only one form
  // undercounts items → the limit silently under-enforces ("limit shows but never reduces").
  const userRow = await db.query(
    `SELECT id, cognito_username, item_unlocks, credit_balance_cents
       FROM users WHERE id::text = $1 OR cognito_username = $1 LIMIT 1`,
    [String(userId)]
  );
  const ids = [String(userId)];
  if (userRow.rows[0]) {
    if (userRow.rows[0].id != null) ids.push(String(userRow.rows[0].id));
    if (userRow.rows[0].cognito_username) ids.push(userRow.rows[0].cognito_username);
  }
  const uniqIds = [...new Set(ids)];

  const unlocked = userRow.rows[0]?.item_unlocks?.[type] || 0;
  const total = free === -1 ? -1 : free + unlocked;

  const current = await countItems(uniqIds, type);

  const remaining = total === -1 ? -1 : Math.max(0, total - current);
  const canUnlock = (userRow.rows[0]?.credit_balance_cents ?? 0) >= price;
  const allowed = total === -1 || remaining > 0;

  return { allowed, current, free, unlocked, total, remaining, price, canUnlock };
}

/**
 * Increment the count of a specific item type for a user.
 * Call this AFTER every successful creation.
 */
/**
 * Count items a user owns across ALL their id forms. `ids` is an array (numeric + cognito).
 * Accepts a single id for backward-compat.
 */
async function countItems(ids, type) {
  const idArr = Array.isArray(ids) ? ids.map(String) : [String(ids)];
  let query;
  switch (type) {
    case 'pages':
      query = `SELECT COUNT(*) as c FROM user_sites WHERE user_id = ANY($1) AND status != 'deleted'`;
      break;
    case 'functions':
      query = `SELECT COUNT(*) as c FROM user_functions WHERE user_id = ANY($1) AND status != 'deleted'`;
      break;
    case 'hosting':
      query = `SELECT COUNT(*) as c FROM hosting_apps WHERE user_id = ANY($1) AND status != 'deleted'`;
      break;
    case 'ai_projects':
      query = `SELECT COUNT(*) as c FROM ai_projects WHERE user_id = ANY($1) AND status != 'deleted'`;
      break;
    default:
      return 0;
  }
  const { rows } = await db.query(query, [idArr]);
  return parseInt(rows[0].c, 10);
}

/**
 * Gate: checks limit and throws if not allowed.
 * Use this in route handlers before creation logic.
 */
async function gate(userId, type) {
  const result = await check(userId, type);
  if (!result.allowed) {
    const err = new Error(`${type} limit reached (${result.current}/${result.free} used). Unlock +1 for $${(result.price / 100).toFixed(2)}.`);
    err.code = 'ITEM_LIMIT_REACHED';
    err.limitInfo = result;
    throw err;
  }
  return result;
}

/**
 * Unlock one or more items by deducting credits.
 * Returns { success, itemType, count, totalCostCents, newBalance }.
 */
async function unlock(userId, type, count = 1) {
  if (!RESTRICTED_TYPES.includes(type)) {
    throw { code: 'TYPE_NOT_RESTRICTED', message: `${type} has no unlock limit` };
  }

  const pricePerItem = PRICES[type] || 100;
  const totalCost = pricePerItem * count;

  // Charge FIRST, atomically: credit_apply() checks the balance under a row lock, so two parallel unlocks can no longer both
  // pass a stale JS-side balance check (the old code read the balance, then updated with no guard) and overspend.
  const ledger = require('./creditLedger');
  const paid = await ledger.apply(userId, -totalCost, { type: 'unlock_item', description: `Unlocked ${count} ${type}(s)` });
  if (!paid.ok) {
    throw { code: 'INSUFFICIENT_CREDITS', message: `Need $${(totalCost / 100).toFixed(2)} to unlock ${count} more ${type}.` };
  }

  // Increment the unlock counter in ONE SQL statement (the old read-modify-write of the whole JSON lost concurrent updates).
  try {
    await db.query(
      `UPDATE users SET item_unlocks = jsonb_set(COALESCE(item_unlocks, '{}'::jsonb), ARRAY[$1::text], to_jsonb(COALESCE((item_unlocks->>$1)::int, 0) + $2::int), true), updated_at = NOW()
        WHERE id::text = $3 OR cognito_username = $3`,
      [type, count, String(userId)]);
  } catch (e) {
    await ledger.apply(userId, totalCost, { type: 'refund', description: `Refund: unlock of ${count} ${type}(s) failed` }).catch(() => {});
    throw e;
  }


  log.info('[itemLimit] unlocked', { userId, type, count, cost: totalCost });

  return {
    success: true,
    itemType: type,
    count,
    totalCostCents: totalCost,
    newBalance: paid.balance_cents,
  };
}

/**
 * Get all limits for a user dashboard overview.
 */
async function getAll(userId) {
  const result = {};
  for (const type of RESTRICTED_TYPES) {
    result[type] = await check(userId, type);
  }
  return result;
}

module.exports = {
  DEFAULTS,
  PRICES,
  RESTRICTED_TYPES,
  check,
  gate,
  unlock,
  getAll,
  countItems,
};
