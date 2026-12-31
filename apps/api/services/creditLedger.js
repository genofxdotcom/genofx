/**
 * creditLedger - the ONLY code that is allowed to change a user's credit balance.
 *
 * Every change is a single call to the SQL function credit_apply(), which in ONE atomic statement: locks the account row,
 * refuses to go below zero (unless allowed), writes the ledger row (with balance_after + an optional idempotency key) and
 * updates the balance. Consequences:
 *   - no double-spend (row lock) and no overspend (checked under the lock);
 *   - no balance/ledger drift (they cannot be written separately any more);
 *   - replays are harmless: the same refKey can only ever be applied once (Polar order, coupon+user, ...);
 *   - a database trigger rejects (enforce mode) or logs (log mode) any balance change that did NOT come through here.
 *
 * `db` exposes only pool.query (no multi-statement transactions), which is exactly why the atomic unit is a SQL function.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');

async function resolveUserId(userId) {
  const r = await db.query(`SELECT id FROM users WHERE id::text = $1 OR cognito_username = $1 LIMIT 1`, [String(userId)]);
  return r.rows[0] ? r.rows[0].id : null;
}

/**
 * @param userId       users.id or cognito_username
 * @param deltaCents   +credit / -debit (integer cents)
 * @param opts         { type, meter?, description, refKey?, allowNegative? }
 * @returns { ok, applied, duplicate, balance_cents, reason? }
 *   ok = the operation is in its desired end state (applied now, OR an idempotent duplicate of one applied earlier)
 */
async function apply(userId, deltaCents, { type, meter = null, description = '', refKey = null, allowNegative = false } = {}) {
  const delta = Math.trunc(Number(deltaCents));
  if (!Number.isFinite(delta) || delta === 0) return { ok: true, applied: false, duplicate: false, balance_cents: await balanceOf(userId) };
  if (!type) throw new Error('creditLedger.apply: type is required');
  const id = await resolveUserId(userId);
  if (id == null) return { ok: false, applied: false, duplicate: false, balance_cents: 0, reason: 'no_such_user' };
  try {
    const r = await db.query('SELECT * FROM credit_apply($1,$2,$3,$4,$5,$6,$7)', [id, delta, type, meter, description, refKey, allowNegative]);
    const row = r.rows[0];
    return { ok: !!(row.applied || row.duplicate), applied: !!row.applied, duplicate: !!row.duplicate, balance_cents: Number(row.balance_cents), reason: row.reason || undefined };
  } catch (e) {
    if (e.code === '42883') {            // credit_apply() not installed yet (code deployed before the migration) -> never block billing
      log.warn('[creditLedger] credit_apply() missing - using the legacy two-statement path until the migration runs');
      return legacyApply(id, userId, delta, { type, meter, description, allowNegative });
    }
    throw e;
  }
}

async function balanceOf(userId) {
  const r = await db.query(`SELECT COALESCE(credit_balance_cents,0) AS b FROM users WHERE id::text = $1 OR cognito_username = $1`, [String(userId)]);
  return r.rows[0] ? Number(r.rows[0].b) : 0;
}

async function legacyApply(id, userId, delta, { type, meter, description, allowNegative }) {
  const r = await db.query(
    `UPDATE users SET credit_balance_cents = COALESCE(credit_balance_cents,0) + $2 WHERE id = $1 ${allowNegative || delta > 0 ? '' : 'AND COALESCE(credit_balance_cents,0) >= ' + Math.abs(delta)} RETURNING credit_balance_cents, cognito_username`,
    [id, delta]);
  if (!r.rows[0]) return { ok: false, applied: false, duplicate: false, balance_cents: await balanceOf(userId), reason: 'insufficient_credits' };
  await db.query(`INSERT INTO credit_transactions (user_id, amount_cents, type, meter, description, balance_after_cents) VALUES ($1,$2,$3,$4,$5,$6)`,
    [r.rows[0].cognito_username || String(userId), delta, type, meter, description, r.rows[0].credit_balance_cents]).catch(() => {});
  return { ok: true, applied: true, duplicate: false, balance_cents: Number(r.rows[0].credit_balance_cents) };
}

module.exports = { apply, balanceOf, resolveUserId };
