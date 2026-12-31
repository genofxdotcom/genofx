/**
 * Credit integrity check. Two independent signals, both cheap:
 *  1. DRIFT   - an account whose balance != the sum of its ledger (someone changed one without the other).
 *  2. DIRECT  - a balance change that did NOT go through credit_apply() in the last N hours (recorded by the DB trigger).
 * Anything found is logged at ERROR so the existing log alerting picks it up. Never mutates data.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');

async function run({ sinceHours = 26 } = {}) {
  const drift = (await db.query(`SELECT user_id, cognito_username, balance_cents, ledger_cents FROM credit_reconciliation WHERE balance_cents <> ledger_cents`)).rows;
  const direct = (await db.query(
    `SELECT user_id, old_cents, new_cents, delta, app_name, db_user, at FROM credit_audit WHERE via <> 'credit_apply' AND at > now() - ($1 || ' hours')::interval ORDER BY at DESC LIMIT 50`,
    [String(sinceHours)])).rows;
  const mode = (await db.query(`SELECT mode FROM credit_guard WHERE id = 1`)).rows[0]?.mode || 'unknown';
  const out = { ok: drift.length === 0 && direct.length === 0, mode, drift, direct };
  if (drift.length) log.error('[credit-integrity] BALANCE != LEDGER for accounts', { count: drift.length, sample: drift.slice(0, 5) });
  if (direct.length) log.error('[credit-integrity] balance changed OUTSIDE credit_apply()', { count: direct.length, sample: direct.slice(0, 5) });
  if (out.ok) log.info('[credit-integrity] ok: every balance matches its ledger, no out-of-band changes', { mode });
  return out;
}
module.exports = { run };
