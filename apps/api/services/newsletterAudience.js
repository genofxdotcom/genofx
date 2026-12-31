/**
 * Audience filters for newsletter campaigns. Everything comes from our own tables: opted-in subscribers (consent,
 * not unsubscribed, no hard bounce, no complaint), joined to their account for plan facts.
 *
 * Filter:
 *   audience: 'all' | 'paid' | 'free' | 'hosting' | 'functions' | 'no_hosting'
 *   signup_within_days: number (optional): only people who signed up in the last N days
 *
 * paid = at least one top-up in the credit ledger. free = none. Subscribers with no account are in 'all' only.
 */
const db = require('../config/db');

const AUDIENCES = ['all', 'paid', 'free', 'hosting', 'functions', 'no_hosting'];

function where(filter = {}) {
  const audience = AUDIENCES.includes(filter.audience) ? filter.audience : 'all';
  const params = [];
  const clauses = [`s.unsubscribed_at IS NULL`, `s.bounced_at IS NULL`, `s.complaint_at IS NULL`];
  const paid = `EXISTS (SELECT 1 FROM credit_transactions t WHERE t.type = 'topup' AND (t.user_id = u.cognito_username OR t.user_id = u.id::text))`;
  const hosting = `EXISTS (SELECT 1 FROM hosting_apps h WHERE h.user_id::text = u.id::text)`;
  const functions = `EXISTS (SELECT 1 FROM user_functions f WHERE f.user_id::text = u.id::text OR f.user_id::text = u.cognito_username)`;
  if (audience === 'paid') clauses.push(paid);
  if (audience === 'free') clauses.push(`u.id IS NOT NULL AND NOT ${paid}`);
  if (audience === 'hosting') clauses.push(hosting);
  if (audience === 'no_hosting') clauses.push(`u.id IS NOT NULL AND NOT ${hosting}`);
  if (audience === 'functions') clauses.push(functions);
  const days = parseInt(filter.signup_within_days, 10);
  if (days > 0) { params.push(String(days)); clauses.push(`u.created_at > NOW() - ($${params.length} || ' days')::interval`); }
  return { audience, sql: clauses.join(' AND '), params };
}

const FROM = `FROM newsletter_subscribers s LEFT JOIN users u ON lower(u.email) = s.email`;

/** Recipients for a filter: email, first name, full name, username. */
async function recipients(filter) {
  const w = where(filter);
  const { rows } = await db.query(
    `SELECT s.email, u.full_name, u.username FROM ${FROM} WHERE ${w.sql} ORDER BY s.consent_at`, w.params);
  return rows.map((r) => {
    const full = (r.full_name || '').trim();
    const first = (full.split(/\s+/)[0]) || (r.username || '') || r.email.split('@')[0];
    return { email: r.email, first_name: first, full_name: full || first, username: r.username || '' };
  });
}

/** Counts for the console preview: each audience at once, for the same signup window. */
async function counts(signupWithinDays) {
  const out = {};
  for (const a of AUDIENCES) {
    const w = where({ audience: a, signup_within_days: signupWithinDays });
    const { rows } = await db.query(`SELECT COUNT(*)::int AS n ${FROM} WHERE ${w.sql}`, w.params);
    out[a] = rows[0].n;
  }
  return out;
}

module.exports = { AUDIENCES, recipients, counts, where };
