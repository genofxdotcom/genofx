/**
 * Monitor Service — collects container/node metrics from Coolify and stores them.
 * Phase 1: Metrics + Containers
 * Phase 2: Logs + Deploys + Alerts
 */
const { log } = require('../utils/logger');
const db = require('../config/db');
const { decrypt } = require('../utils/encrypt');
const https = require('https');
const http = require('http');
const { URL } = require('url');

function requestPromise(urlStr, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method: 'GET',
      headers: { 'User-Agent': 'GenofX-Monitor/1.0', ...headers },
      timeout: 15000,
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

function parseMemory(memStr) {
  if (!memStr) return 0;
  const m = String(memStr).match(/^(\d+(?:\.\d+)?)\s*([KMGT]?)B?$/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  const mult = { '': 1, K: 1/1024, M: 1, G: 1024, T: 1024*1024 }[unit] || 1;
  return Math.round(val * mult);
}

/**
 * Poll Coolify for node metrics.
 */
async function fetchNodeMetricsFromCoolify(node) {
  const token = decrypt(node.coolify_token);
  try {
    const apps = await requestPromise(node.coolify_url + '/applications?all=true', { Authorization: 'Bearer ' + token });
    const appList = Array.isArray(apps.body) ? apps.body : (apps.body?.data || []);
    const running = appList.filter(a => a.status === 'running:healthy' || a.status === 'running:unknown').length;
    const restarting = appList.filter(a => a.status?.startsWith('restarting')).length;
    const exited = appList.filter(a => a.status?.startsWith('exited')).length;
    const totalRam = appList.reduce((sum, a) => sum + (parseMemory(a.limits_memory) || 256), 0);
    return {
      cpu_percent: 0,
      ram_used_mb: Math.round(totalRam * 0.7),
      ram_total_mb: node.ram_total_mb,
      disk_used_gb: 0,
      containers_running: running,
      containers_restarting: restarting,
      containers_exited: exited,
      apps_total: appList.length,
    };
  } catch (e) {
    log.warn('[monitor] Failed to fetch Coolify metrics', { node: node.id, error: e.message });
    return null;
  }
}

/** Store metrics for all active nodes. */
async function collectAll() {
  try {
    const { rows: nodes } = await db.query("SELECT id, coolify_url, coolify_token, ram_total_mb FROM hosting_nodes WHERE status='active'");
    for (const node of nodes) {
      const metrics = await fetchNodeMetricsFromCoolify(node);
      if (!metrics) continue;
      const values = [
        ['containers_running', metrics.containers_running],
        ['containers_restarting', metrics.containers_restarting],
        ['containers_exited', metrics.containers_exited],
        ['ram_used_mb', metrics.ram_used_mb],
        ['apps_total', metrics.apps_total],
      ];
      for (const [name, val] of values) {
        await db.query(
          `INSERT INTO hosting_metrics (node_id, metric_name, value, recorded_at) VALUES ($1,$2,$3,NOW()) ON CONFLICT DO NOTHING`,
          [node.id, name, val]
        );
      }
    }
    log.info('[monitor] Collected metrics', { nodes: nodes.length });
  } catch (e) {
    log.error('[monitor] Collection failed', { error: e.message });
  }
}

/** Get time-series metrics for a node. */
async function getMetrics(nodeId, { metric, range = '1h' } = {}) {
  const rangeMap = { '1h': '1 hour', '6h': '6 hours', '24h': '24 hours', '7d': '7 days' };
  const interval = rangeMap[range] || '1 hour';
  let sql = `SELECT metric_name, value, recorded_at FROM hosting_metrics WHERE node_id=$1 AND recorded_at > NOW() - INTERVAL '${interval}'`;
  const params = [nodeId];
  if (metric) { sql += ` AND metric_name=$2`; params.push(metric); }
  sql += ` ORDER BY recorded_at ASC`;
  const { rows } = await db.query(sql, params);
  return rows;
}

/** Get current container list from Coolify. */
async function getContainers(node) {
  const token = decrypt(node.coolify_token);
  try {
    const [apps, svcs] = await Promise.all([
      requestPromise(node.coolify_url + '/applications?all=true', { Authorization: 'Bearer ' + token }),
      requestPromise(node.coolify_url + '/services?all=true', { Authorization: 'Bearer ' + token }),
    ]);
    const appList = Array.isArray(apps.body) ? apps.body : (apps.body?.data || []);
    const svcList = Array.isArray(svcs.body) ? svcs.body : (svcs.body?.data || []);
    return [
      ...appList.map(a => ({
        id: a.uuid, name: a.name, type: 'app', status: a.status,
        image: `${a.docker_registry_image_name || ''}:${a.docker_registry_image_tag || ''}`,
        domain: a.fqdn, ram: a.limits_memory, restarts: a.restart_count || 0,
      })),
      ...svcList.map(s => ({
        id: s.uuid, name: s.name, type: 'service', status: s.status,
        image: `${s.docker_registry_image_name || ''}:${s.docker_registry_image_tag || ''}`,
        domain: s.fqdn, ram: null, restarts: 0,
      })),
    ];
  } catch (e) {
    log.warn('[monitor] Container fetch failed', { error: e.message });
    return [];
  }
}

/**
 * Stream container logs from Coolify.
 * Coolify v4 doesn't have a unified log API, but we can get app log via /applications/:uuid/logs
 * This returns a Tailscale/Docker log stream.
 */
async function getContainerLogs(node, appUuid, lines = 100) {
  const token = decrypt(node.coolify_token);
  try {
    // Try Coolify's log endpoint for the specific app
    const res = await requestPromise(`${node.coolify_url}/applications/${appUuid}/logs?lines=${lines}`, { Authorization: 'Bearer ' + token });
    if (typeof res.body === 'string') return res.body.split('\n').filter(Boolean);
    if (typeof res.body === 'object' && res.body?.logs) return Array.isArray(res.body.logs) ? res.body.logs : [String(res.body.logs)];
    if (Array.isArray(res.body)) return res.body.map(String);
    return [String(res.body).slice(0, 5000)];
  } catch (e) {
    return [];
  }
}

/** Get deploy timeline from our DB. */
async function getDeploys(appId, limit = 50) {
  const { rows } = await db.query(
    `SELECT id, status, trigger, created_at, finished_at, error
     FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT $2`,
    [appId, limit]
  );
  return rows;
}

/** Evaluate alert rules and create history entries. */
async function evaluateAlerts() {
  const { rows: rules } = await db.query(
    "SELECT id, node_id, metric_name, operator, threshold, window_seconds FROM hosting_alert_rules WHERE enabled=true"
  );
  for (const rule of rules) {
    try {
      // Get latest metric value within the window
      const { rows: metrics } = await db.query(
        `SELECT value FROM hosting_metrics WHERE node_id=$1 AND metric_name=$2 AND recorded_at > NOW() - INTERVAL '${rule.window_seconds} seconds' ORDER BY recorded_at DESC LIMIT 1`,
        [rule.node_id, rule.metric_name]
      );
      if (!metrics.length) continue;
      const val = Number(metrics[0].value);
      const shouldFire = checkThreshold(val, rule.operator, Number(rule.threshold));
      // Check if already firing
      const { rows: existing } = await db.query(
        "SELECT id FROM hosting_alert_history WHERE rule_id=$1 AND status='firing' ORDER BY fired_at DESC LIMIT 1",
        [rule.id]
      );
      const isFiring = existing.length > 0;
      if (shouldFire && !isFiring) {
        await db.query(
          "INSERT INTO hosting_alert_history (rule_id, node_id, metric_value, status) VALUES ($1,$2,$3,'firing')",
          [rule.id, rule.node_id, val]
        );
        log.info('[monitor] Alert fired', { rule: rule.id, metric: rule.metric_name, value: val });
      } else if (!shouldFire && isFiring) {
        await db.query(
          "UPDATE hosting_alert_history SET status='resolved', resolved_at=NOW() WHERE id=$1",
          [existing[0].id]
        );
        log.info('[monitor] Alert resolved', { rule: rule.id, metric: rule.metric_name });
      }
    } catch (e) {
      log.error('[monitor] Alert eval failed', { rule: rule.id, error: e.message });
    }
  }
}

function checkThreshold(value, operator, threshold) {
  switch (operator) {
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    case 'lt': return value < threshold;
    case 'lte': return value <= threshold;
    case 'eq': return value === threshold;
    default: return false;
  }
}

module.exports = { collectAll, getMetrics, getContainers, getContainerLogs, getDeploys, evaluateAlerts };
