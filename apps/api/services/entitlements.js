/**
 * Entitlements - ONE place that answers "may this account do this, and who pays?".
 *
 * The bug this replaces: every gate decided by a PLAN LABEL ("free" => hard stop at the limit). A user with $99 of
 * credits who used up the free allowance was told "free builds finished" even though credits exist to pay for more -
 * and in practice nobody was ever billed for AI (0 of 27 users are advertiser accounts, the only ones the old AI gate
 * billed per token; 1 AI charge ever recorded).
 *
 * The rule, for every metered service:
 *     within the free allowance            -> allowed, FREE
 *     past it, and the account has credits -> allowed, METERED (billed from credits)
 *     past it, and no credits              -> blocked, with an honest reason
 *     enterprise / advertiser accounts     -> allowed, METERED (billed via their arrangement)
 */
'use strict';
const db = require('../config/db');
const { PLAN_LIMITS } = require('../config/plans');

/** A credit-paid AI build needs at least this balance to START (it is also capped by the balance while running). */
const MIN_METERED_AI_START_CENTS = 10;

const idClause = '(id::text = $1 OR cognito_username = $1)';

async function getAccount(userId) {
  try {
    const r = await db.query(`SELECT id, cognito_username, plan, is_advertiser, COALESCE(credit_balance_cents,0) AS bal FROM users WHERE ${idClause}`, [String(userId)]);
    const row = r.rows[0] || {};
    return { id: row.id != null ? String(row.id) : null, cognito: row.cognito_username || null, plan: row.plan || 'free', advertiser: !!row.is_advertiser, balanceCents: Number(row.bal || 0) };
  } catch { return { id: null, cognito: null, plan: 'free', advertiser: false, balanceCents: 0 }; }
}

async function getBalanceCents(userId) { return (await getAccount(userId)).balanceCents; }
async function hasCredits(userId, minCents = 1) { return (await getBalanceCents(userId)) >= minCents; }

/** All the ids ai_usage rows for this account may be keyed by (cognito sub, numeric id, or whatever the caller passed). */
const usageKeys = (userId, acct) => [...new Set([String(userId), acct.cognito, acct.id].filter(Boolean))];

/**
 * AI builds this account has started: rolling 24h and the current calendar month (UTC).
 * Counted from ai_usage (append-only, one row per build) - NOT from ai_messages joined to ai_projects: deleting a project
 * deletes its messages, which used to reset the user's own free allowance.
 */
async function countAiBuilds(userId, acct) {
  const a = acct || await getAccount(userId);
  const r = await db.query(
    `SELECT COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 day')    AS d,
            COUNT(*) FILTER (WHERE created_at >= date_trunc('month', NOW())) AS mth
       FROM ai_usage WHERE user_id = ANY($1::text[]) AND model_slug <> 'refunded'`,
    [usageKeys(userId, a)]
  ).catch(() => ({ rows: [{ d: 0, mth: 0 }] }));
  return { today: parseInt(r.rows[0].d || 0, 10), month: parseInt(r.rows[0].mth || 0, 10) };
}

/**
 * @returns {{allowed:boolean, mode:'free'|'metered'|'blocked', reason?:string, plan, sessionsToday, sessionsMonth,
 *            limitDaily, limitMonthly, balanceCents, message?:string}}
 */
async function authorizeAiBuild(userId) {
  const acct = await getAccount(userId);
  const counts = await countAiBuilds(userId, acct);
  const plan = acct.advertiser ? 'enterprise' : 'free';
  const lim = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const limitDaily = lim.ai_sessions_daily ?? 1;
  const limitMonthly = lim.ai_sessions_monthly ?? Infinity;
  const base = { plan, sessionsToday: counts.today, sessionsMonth: counts.month, limitDaily, limitMonthly, balanceCents: acct.balanceCents };

  if (plan === 'enterprise') return { ...base, allowed: true, mode: 'metered' };

  const overDaily = counts.today >= limitDaily;
  const overMonthly = counts.month >= limitMonthly;
  if (!overDaily && !overMonthly) return { ...base, allowed: true, mode: 'free' };

  const reason = overMonthly ? 'monthly' : 'daily';
  if (acct.balanceCents >= MIN_METERED_AI_START_CENTS) return { ...base, allowed: true, mode: 'metered', reason };

  const what = reason === 'monthly' ? `this month's ${limitMonthly} free builds` : `today's ${limitDaily} free build${limitDaily === 1 ? '' : 's'}`;
  return {
    ...base, allowed: false, mode: 'blocked', reason: acct.balanceCents > 0 ? 'low_balance' : reason,
    message: acct.balanceCents > 0
      ? `You've used ${what}, and your balance ($${(acct.balanceCents / 100).toFixed(2)}) is below the $${(MIN_METERED_AI_START_CENTS / 100).toFixed(2)} needed to start a credit-paid build. Add credits to keep building.`
      : `You've used ${what}. Add credits to keep building - past the free builds you only pay for the tokens each build actually uses.`,
  };
}

/**
 * ATOMICALLY decide and record a build: under one advisory lock the database counts the account's builds, picks
 * free / metered / blocked, and inserts a 'reserved' ai_usage row. N parallel requests can no longer all pass the check
 * before any is recorded. The route later fills the row in with the real token counts (or marks it 'refunded').
 * @returns {{allowed:boolean, mode:'free'|'metered'|'blocked', usageId:string|null, buildsToday:number, buildsMonth:number}}
 */
async function reserveAiBuild(userId, projectId) {
  const acct = await getAccount(userId);
  const plan = acct.advertiser ? 'enterprise' : 'free';
  const lim = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const BIG = 2147483647;
  // Advertiser/enterprise accounts have no free allowance: every build is token-metered (0/0 => never 'free').
  const daily = acct.advertiser ? 0 : (Number.isFinite(lim.ai_sessions_daily) ? lim.ai_sessions_daily : BIG);
  const monthly = acct.advertiser ? 0 : (Number.isFinite(lim.ai_sessions_monthly) ? lim.ai_sessions_monthly : BIG);
  const meteredOk = acct.advertiser || acct.balanceCents >= MIN_METERED_AI_START_CENTS;
  const r = await db.query('SELECT * FROM ai_reserve_build($1::text[], $2, $3, $4, $5)', [usageKeys(userId, acct), daily, monthly, meteredOk, projectId || '']);
  const row = r.rows[0];
  return { allowed: row.mode !== 'blocked', mode: row.mode, usageId: row.usage_id || null, buildsToday: row.builds_today, buildsMonth: row.builds_month };
}

/** Give the allowance back when a build produced nothing (error before any work). Append-only: marks, never deletes. */
async function refundAiBuild(usageId) {
  if (!usageId) return;
  await db.query(`UPDATE ai_usage SET model_slug = 'refunded' WHERE id = $1 AND model_slug = 'reserved'`, [usageId]).catch(() => {});
}

module.exports = { reserveAiBuild, refundAiBuild, getAccount, getBalanceCents, hasCredits, countAiBuilds, authorizeAiBuild, MIN_METERED_AI_START_CENTS };
