const { sendError } = require('../utils/sendError');
/**
 * Admin summary — one generic endpoint feeding the summary strip on every service page.
 *   GET /api/admin/summary?service=workers|builds|hosting|functions|pages|database|billing&days=7
 *   -> { service, generated_at, cards: [{ key, label, value, unit?, status: 'ok'|'warn'|'bad'|'info' }], series: [{ day, count }] }
 *
 * Every query is tolerant: a missing table yields a 0 card instead of a 500, so the strip never blanks the page.
 * Thresholds are deliberately simple and live in one place (STATUS below) so they are easy to tune.
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const requireAdmin = require('../middleware/requireAdmin');

const one = async (sql, params = []) => {
  try { const r = await db.query(sql, params); return Number(Object.values(r.rows[0] || { v: 0 })[0] || 0); }
  catch { return 0; }
};
const rows = async (sql, params = []) => {
  try { return (await db.query(sql, params)).rows; } catch { return []; }
};

const STATUS = {
  failRate: (v) => (v >= 0.2 ? 'bad' : v >= 0.05 ? 'warn' : 'ok'),
  stuck: (v) => (v > 0 ? 'bad' : 'ok'),
  errors: (v) => (v > 0 ? 'warn' : 'ok'),
  info: () => 'info',
};

const card = (key, label, value, status = 'info', unit) => ({ key, label, value, status, ...(unit ? { unit } : {}) });

async function series(sqlByDay, days) {
  const r = await rows(sqlByDay, [days]);
  return r.map(x => ({ day: x.day, count: Number(x.count || 0) }));
}

const SERVICES = {
  async workers(days) {
    const cards = [
      card('active', 'Active workers', await one(`SELECT COUNT(*)::int FROM user_workers WHERE status='active'`)),
      card('errors', 'Workers in error', await one(`SELECT COUNT(*)::int FROM user_workers WHERE status='error'`), 'warn'),
      card('invocations', `Invocations (${days}d)`, await one(`SELECT COUNT(*)::int FROM function_invocations WHERE created_at >= NOW() - ($1 || ' days')::interval`, [days])),
      card('queue_depth', 'Queue messages pending', await one(`SELECT COUNT(*)::int FROM queue_messages WHERE status='pending'`)),
      card('dead_letters', 'Dead-lettered messages', await one(`SELECT COUNT(*)::int FROM queue_messages WHERE status='dead'`), 'warn'),
      card('cron_workers', 'Workers with crons', await one(`SELECT COUNT(*)::int FROM user_workers WHERE crons IS NOT NULL AND crons::text NOT IN ('[]','null')`)),
    ];
    const failed = await one(`SELECT COUNT(*)::int FROM function_invocations WHERE created_at >= NOW() - ($1 || ' days')::interval AND status='error'`, [days]);
    const total = cards[2].value;
    cards.push(card('error_rate', 'Error rate', total ? Math.round((failed / total) * 1000) / 10 : 0, STATUS.failRate(total ? failed / total : 0), '%'));
    const s = await series(`SELECT DATE(created_at)::text AS day, COUNT(*)::int AS count FROM function_invocations WHERE created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },

  async builds(days) {
    const stuck = await one(`SELECT COUNT(*)::int FROM builds WHERE status IN ('queued','building') AND created_at < NOW() - INTERVAL '20 minutes'`);
    const failed = await one(`SELECT COUNT(*)::int FROM builds WHERE status='failed' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]);
    const ok = await one(`SELECT COUNT(*)::int FROM builds WHERE status='success' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]);
    const spot = await one(`SELECT COUNT(*)::int FROM builds WHERE capacity='spot' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]);
    const total = ok + failed;
    const cards = [
      card('in_progress', 'Building now', await one(`SELECT COUNT(*)::int FROM builds WHERE status IN ('queued','building')`)),
      card('stuck', 'Stuck > 20 min', stuck, STATUS.stuck(stuck)),
      card('success', `Succeeded (${days}d)`, ok, 'ok'),
      card('failed', `Failed (${days}d)`, failed, STATUS.failRate(total ? failed / total : 0)),
      card('fail_rate', 'Failure rate', total ? Math.round((failed / total) * 1000) / 10 : 0, STATUS.failRate(total ? failed / total : 0), '%'),
      card('spot_share', 'Spot share', (ok + failed + spot) ? Math.round((spot / (ok + failed + spot)) * 100) : 0, 'info', '%'),
    ];
    const s = await series(`SELECT DATE(created_at)::text AS day, COUNT(*)::int AS count FROM builds WHERE created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },

  async hosting(days) {
    const byStatus = await rows(`SELECT status, COUNT(*)::int AS n FROM hosting_apps GROUP BY status`);
    const n = (s) => Number((byStatus.find(x => x.status === s) || {}).n || 0);
    const cards = [
      card('running', 'Running apps', n('running')),
      card('sleeping', 'Sleeping apps', n('sleeping')),
      card('building', 'Building', n('building')),
      card('crashing', 'Crash-looping', n('crashed') + n('crash_loop'), STATUS.errors(n('crashed') + n('crash_loop'))),
      card('apps', 'Total apps', byStatus.reduce((a, x) => a + Number(x.n), 0)),
    ];
    const s = await series(`SELECT DATE(created_at)::text AS day, COUNT(*)::int AS count FROM hosting_apps WHERE created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },

  async functions(days) {
    const cards = [
      card('active', 'Active functions', await one(`SELECT COUNT(*)::int FROM user_functions WHERE status='active'`)),
      card('errors', 'Functions in error', await one(`SELECT COUNT(*)::int FROM user_functions WHERE status='error'`), 'warn'),
      card('git', 'Git-linked', await one(`SELECT COUNT(*)::int FROM user_functions WHERE git_url IS NOT NULL`)),
      card('ci', 'Built in CI', await one(`SELECT COUNT(*)::int FROM user_functions WHERE build_source='ci'`)),
      card('invocations', `Invocations (${days}d)`, await one(`SELECT COUNT(*)::int FROM function_invocations WHERE created_at >= NOW() - ($1 || ' days')::interval`, [days])),
    ];
    const s = await series(`SELECT DATE(created_at)::text AS day, COUNT(*)::int AS count FROM function_invocations WHERE created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },

  async pages(days) {
    const cards = [
      card('live', 'Live sites', await one(`SELECT COUNT(*)::int FROM user_sites WHERE status='live'`)),
      card('failed', 'Failed deploys (' + days + 'd)', await one(`SELECT COUNT(*)::int FROM site_deployments WHERE status='failed' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]), 'warn'),
      card('deploys', `Deploys (${days}d)`, await one(`SELECT COUNT(*)::int FROM site_deployments WHERE created_at >= NOW() - ($1 || ' days')::interval`, [days])),
      card('ci', 'Built in CI', await one(`SELECT COUNT(*)::int FROM user_sites WHERE build_source='ci'`)),
      card('storage_gb', 'Storage (GB)', Math.round((await one(`SELECT COALESCE(SUM(storage_bytes),0)::bigint FROM user_sites`)) / 1073741824 * 100) / 100, 'info', 'GB'),
    ];
    const s = await series(`SELECT DATE(created_at)::text AS day, COUNT(*)::int AS count FROM site_deployments WHERE created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },

  async database(days) {
    const cards = [
      card('databases', 'Databases', await one(`SELECT COUNT(*)::int FROM do_databases`)),
      card('owners', 'Owners', await one(`SELECT COUNT(DISTINCT user_id)::int FROM do_databases`)),
      card('read_rows', `Rows read (${days}d)`, await one(`SELECT COALESCE(SUM(-amount_cents),0)::bigint FROM credit_transactions WHERE meter='db_rows_read' AND created_at >= NOW() - ($1 || ' days')::interval`, [days])),
      card('write_rows', `Rows written (${days}d)`, await one(`SELECT COALESCE(SUM(-amount_cents),0)::bigint FROM credit_transactions WHERE meter='db_rows_written' AND created_at >= NOW() - ($1 || ' days')::interval`, [days])),
    ];
    return { cards, series: [] };
  },

  async billing(days) {
    const usage = await one(`SELECT COALESCE(-SUM(amount_cents),0)::bigint FROM credit_transactions WHERE type='usage' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]);
    const topups = await one(`SELECT COALESCE(SUM(amount_cents),0)::bigint FROM credit_transactions WHERE type='topup' AND created_at >= NOW() - ($1 || ' days')::interval`, [days]);
    const liability = await one(`SELECT COALESCE(SUM(credit_balance_cents),0)::bigint FROM users`);
    const cards = [
      card('usage_revenue', `Usage charged (${days}d)`, Math.round(usage) / 100, 'info', '$'),
      card('topups', `Credits bought (${days}d)`, Math.round(topups) / 100, 'info', '$'),
      card('liability', 'Unspent credits owed', Math.round(liability) / 100, 'info', '$'),
      card('abuse_open', 'Open abuse reports', await one(`SELECT COUNT(*)::int FROM abuse_reports WHERE status='open'`), 'warn'),
    ];
    const s = await series(`SELECT DATE(created_at)::text AS day, COALESCE(-SUM(amount_cents),0)::int AS count FROM credit_transactions WHERE type='usage' AND created_at >= NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, days);
    return { cards, series: s };
  },
};

router.get('/', requireAdmin, async (req, res) => {
  const service = String(req.query.service || '');
  const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 7));
  const fn = SERVICES[service];
  if (!fn) return res.status(400).json({ error: `service must be one of: ${Object.keys(SERVICES).join(', ')}` });
  try {
    const out = await fn(days);
    res.json({ service, days, generated_at: new Date().toISOString(), ...out });
  } catch (e) { sendError(res, e, 'adminSummaryRoutes'); }
});

module.exports = router;
