/**
 * Workflow Execution Engine
 *
 * Executes workflow graphs (nodes + edges) in topological order.
 * Each compute node (code, function, http) costs 1 compute unit.
 * Logic nodes (condition, switch, loop, delay, merge) are free.
 */

const db = require('../config/db');
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

const MAX_LOOP_ITERATIONS = 1000;
const MAX_WORKFLOW_TIMEOUT_MS = 60000;
const COMPUTE_NODE_TYPES = ['code', 'function', 'http', 'transform', 'integration'];

// ─── Execute a workflow ──────────────────────────────────────────────────────
async function execute(workflow, trigger = { type: 'manual', data: {} }) {
  const startTime = Date.now();

  const runResult = await db.query(
    `INSERT INTO workflow_runs (workflow_id, user_id, status, trigger_type, trigger_data)
     VALUES ($1, $2, 'running', $3, $4) RETURNING *`,
    [workflow.id, workflow.user_id, trigger.type, JSON.stringify(trigger.data)]
  );
  const run = runResult.rows[0];

  const nodes = typeof workflow.nodes === 'string' ? JSON.parse(workflow.nodes) : workflow.nodes || [];
  const edges = typeof workflow.edges === 'string' ? JSON.parse(workflow.edges) : workflow.edges || [];

  const order = topologicalSort(nodes, edges);
  const context = { trigger: trigger.data, nodes: {} };
  let computeUnits = 0;
  let error = null;

  try {
    for (const nodeId of order) {
      if (Date.now() - startTime > MAX_WORKFLOW_TIMEOUT_MS) {
        throw new Error(`Workflow timeout (${MAX_WORKFLOW_TIMEOUT_MS / 1000}s exceeded)`);
      }

      const node = nodes.find(n => n.id === nodeId);
      if (!node) continue;

      const nodeType = node.data?.type || node.type || 'unknown';

      // Skip trigger nodes
      if (['webhook', 'cron', 'manual', 'event'].includes(nodeType)) {
        context.nodes[nodeId] = { output: trigger.data };
        continue;
      }

      // Check if all incoming edges lead from skipped nodes
      const incomingEdges = edges.filter(e => e.target === nodeId);
      const shouldSkip = incomingEdges.length > 0 && incomingEdges.every(e => {
        const src = context.nodes[e.source];
        return src && src._skipped;
      });
      if (shouldSkip) {
        context.nodes[nodeId] = { output: null, _skipped: true };
        await logNode(run.id, nodeId, nodeType, 'skipped', null, null, null, 0);
        continue;
      }

      const input = gatherInput(nodeId, edges, context);
      const nodeStart = Date.now();
      await logNode(run.id, nodeId, nodeType, 'running', input, null, null, 0);

      try {
        const output = await executeNode(node, input, context, workflow.user_id);

        if (COMPUTE_NODE_TYPES.includes(nodeType)) {
          computeUnits++;
          try { await meter.record(workflow.user_id, 'functions', 'compute', 1); } catch {}
        }

        context.nodes[nodeId] = { output };

        if (nodeType === 'condition' || nodeType === 'switch') {
          markSkippedBranches(nodeId, output, edges, context, nodes);
        }

        const duration = Date.now() - nodeStart;
        await updateNodeLog(run.id, nodeId, 'completed', output, null, duration);
      } catch (nodeErr) {
        const duration = Date.now() - nodeStart;
        await updateNodeLog(run.id, nodeId, 'failed', null, nodeErr.message, duration);

        const onError = node.data?.onError || 'stop';
        if (onError === 'stop') {
          throw new Error(`Node "${node.data?.label || nodeId}" failed: ${nodeErr.message}`);
        }
        context.nodes[nodeId] = { output: null, error: nodeErr.message };
      }
    }
  } catch (e) {
    error = e.message;
  }

  const duration = Date.now() - startTime;
  const status = error ? 'failed' : 'completed';

  await db.query(
    `UPDATE workflow_runs SET status=$2, error=$3, duration_ms=$4, compute_units=$5, completed_at=NOW(),
     node_results=$6 WHERE id=$1`,
    [run.id, status, error, duration, computeUnits, JSON.stringify(context.nodes)]
  );

  await db.query(`UPDATE user_workflows SET run_count=run_count+1, last_run_at=NOW() WHERE id=$1`, [workflow.id]);

  return { id: run.id, status, duration_ms: duration, compute_units: computeUnits, error };
}

// ─── Execute a single node ───────────────────────────────────────────────────
async function executeNode(node, input, context, userId) {
  const type = node.data?.type || node.type;
  const config = node.data?.config || node.data || {};

  switch (type) {
    case 'condition': {
      const expr = config.expression || 'true';
      const result = safeEval(expr, { data: input, context });
      return { branch: result ? 'true' : 'false', value: result };
    }

    case 'switch': {
      const cases = config.cases || [];
      for (const c of cases) {
        if (safeEval(c.expression, { data: input, context })) {
          return { branch: c.name || c.id, matched: true };
        }
      }
      return { branch: 'default', matched: false };
    }

    case 'delay': {
      const ms = Math.min((config.seconds || 1) * 1000, 30000);
      await new Promise(r => setTimeout(r, ms));
      return { delayed_ms: ms };
    }

    case 'loop': {
      const items = getNestedValue(input, config.source || 'items') || [];
      const limit = Math.min(items.length, MAX_LOOP_ITERATIONS);
      const results = [];
      for (let i = 0; i < limit; i++) results.push({ index: i, item: items[i] });
      return { items: results, count: limit, truncated: items.length > MAX_LOOP_ITERATIONS };
    }

    case 'merge': return { merged: input };

    case 'transform': {
      const mapping = config.mapping || {};
      const result = {};
      for (const [key, path] of Object.entries(mapping)) {
        result[key] = getNestedValue(input, path);
      }
      return result;
    }

    case 'code': {
      const code = config.code || 'return {};';
      return safeEval(`(function(data, context) { ${code} })(data, context)`, { data: input, context });
    }

    case 'function': {
      const funcId = config.function_id;
      if (!funcId) throw new Error('function_id required');
      const lambdaDeploy = require('./lambdaDeployService');
      const result = await lambdaDeploy.invokeFunction(funcId, { body: JSON.stringify(input) });
      return result.result || result;
    }

    case 'http': {
      const url = config.url;
      if (!url) throw new Error('url required');
      const method = (config.method || 'GET').toUpperCase();
      const headers = config.headers || {};
      const body = method !== 'GET' && method !== 'HEAD' ? JSON.stringify(config.body || input) : undefined;
      const resp = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body });
      const text = await resp.text();
      let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
      return { status: resp.status, body: parsed };
    }

    case 'db-read': {
      const collection = config.collection;
      if (!collection) throw new Error('collection required');
      const r = await db.query(
        `SELECT data FROM user_documents WHERE user_id=$1 AND collection=$2 LIMIT 100`,
        [userId, collection]
      );
      return { documents: r.rows.map(row => row.data), count: r.rows.length };
    }

    case 'db-write': {
      const collection = config.collection;
      if (!collection) throw new Error('collection required');
      const doc = config.document || input;
      await db.query(
        `INSERT INTO user_documents (user_id, collection, data) VALUES ($1, $2, $3)`,
        [userId, collection, JSON.stringify(doc)]
      );
      return { written: true, collection };
    }

    case 'storage-read': {
      const path = config.path;
      if (!path) throw new Error('path required');
      const r = await fetch(`http://127.0.0.1:5000/api/drive/file?path=${encodeURIComponent(path)}&userId=${userId}`);
      if (!r.ok) throw new Error(`Storage read failed: ${r.status}`);
      return await r.json();
    }

    case 'storage-write': {
      const path = config.path;
      if (!path) throw new Error('path required');
      const content = config.content || JSON.stringify(input);
      const r = await fetch('http://127.0.0.1:5000/api/drive/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, data: content, userId }),
      });
      if (!r.ok) throw new Error(`Storage write failed: ${r.status}`);
      return { written: true, path };
    }

    case 'webhook-call': {
      const url = config.url;
      if (!url) throw new Error('url required');
      const payload = config.payload || input;
      const resp = await fetch(url, { method: config.method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      return { status: resp.status, ok: resp.ok };
    }

    case 'integration': {
      const { app, action } = config;
      if (!app || !action) throw new Error('app and action required');
      const r = await fetch('http://127.0.0.1:5000/api/integrations/execute', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app, action, params: config.params || input, userId }),
      });
      if (!r.ok) throw new Error(`Integration execute failed: ${r.status}`);
      return await r.json();
    }

    default:
      throw new Error(`Unknown node type: ${type}`);
  }
}

// ─── Cron runner ─────────────────────────────────────────────────────────────
async function runDueCronWorkflows() {
  try {
    const r = await db.query(
      `SELECT * FROM user_workflows WHERE status='active' AND trigger_type='cron'`
    );

    for (const workflow of r.rows) {
      const cronConfig = typeof workflow.trigger_config === 'string'
        ? JSON.parse(workflow.trigger_config) : workflow.trigger_config || {};
      const cronExpr = cronConfig.schedule || cronConfig.cron;
      if (!cronExpr) continue;

      if (shouldRunCron(cronExpr, workflow.last_run_at)) {
        try {
          const check = await meter.checkLimit(workflow.user_id, 'compute', 1);
          if (!check.allowed) continue;
        } catch { continue; }

        try {
          await execute(workflow, { type: 'cron', data: { scheduled_at: new Date().toISOString() } });
        } catch (e) {
          log('error', `[workflow-cron] ${workflow.id}: ${e.message}`);
        }
      }
    }
  } catch (e) {
    log('error', `[workflow-cron-runner] ${e.message}`);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function topologicalSort(nodes, edges) {
  const graph = {};
  const inDegree = {};
  for (const node of nodes) {
    graph[node.id] = [];
    inDegree[node.id] = 0;
  }
  for (const edge of edges) {
    if (graph[edge.source]) graph[edge.source].push(edge.target);
    inDegree[edge.target] = (inDegree[edge.target] || 0) + 1;
  }

  const queue = nodes.filter(n => (inDegree[n.id] || 0) === 0).map(n => n.id);
  const order = [];

  while (queue.length > 0) {
    const current = queue.shift();
    order.push(current);
    for (const neighbor of (graph[current] || [])) {
      inDegree[neighbor]--;
      if (inDegree[neighbor] === 0) queue.push(neighbor);
    }
  }

  // Add any remaining nodes (handles cycles gracefully)
  for (const node of nodes) {
    if (!order.includes(node.id)) order.push(node.id);
  }

  return order;
}

function gatherInput(nodeId, edges, context) {
  const incoming = edges.filter(e => e.target === nodeId);
  if (incoming.length === 0) return context.trigger || {};
  if (incoming.length === 1) {
    const src = context.nodes[incoming[0].source];
    return src?.output || {};
  }
  // Multiple inputs — merge
  const merged = {};
  for (const edge of incoming) {
    const src = context.nodes[edge.source];
    if (src?.output && typeof src.output === 'object') {
      Object.assign(merged, src.output);
    }
  }
  return merged;
}

function markSkippedBranches(nodeId, output, edges, context, nodes) {
  const branch = output?.branch;
  const outEdges = edges.filter(e => e.source === nodeId);
  for (const edge of outEdges) {
    // If the edge has a sourceHandle that doesn't match the branch, skip that path
    const handle = edge.sourceHandle || edge.label;
    if (handle && handle !== branch) {
      context.nodes[edge.target] = { output: null, _skipped: true };
    }
  }
}

function getNestedValue(obj, path) {
  if (!path || !obj) return obj;
  const parts = path.split('.');
  let val = obj;
  for (const p of parts) {
    if (val == null) return undefined;
    val = val[p];
  }
  return val;
}

function safeEval(expr, scope) {
  try {
    const fn = new Function('data', 'context', `"use strict"; return (${expr});`);
    return fn(scope.data, scope.context);
  } catch (e) {
    return false;
  }
}

function shouldRunCron(cronExpr, lastRunAt) {
  // Simple cron check: ensure at least 1 min has passed since last run
  // Full cron parsing would use cron-parser, but for now this is sufficient
  if (!lastRunAt) return true;
  const lastRun = new Date(lastRunAt).getTime();
  const now = Date.now();
  const intervalMs = parseCronInterval(cronExpr);
  return (now - lastRun) >= intervalMs;
}

function parseCronInterval(expr) {
  // Parse simple cron patterns into millisecond intervals
  // */5 * * * * → every 5 min → 300000
  // 0 * * * * → every hour → 3600000
  // 0 0 * * * → every day → 86400000
  if (!expr) return 3600000;
  const parts = expr.trim().split(/\s+/);
  if (parts.length < 5) return 3600000;

  const [min, hour, dom, mon, dow] = parts;

  if (min.startsWith('*/')) {
    const interval = parseInt(min.slice(2)) || 5;
    return interval * 60 * 1000;
  }
  if (min === '0' && hour === '*') return 3600000;       // every hour
  if (min === '0' && hour === '0') return 86400000;      // every day
  if (hour.startsWith('*/')) {
    const interval = parseInt(hour.slice(2)) || 1;
    return interval * 3600000;
  }
  return 3600000; // default: every hour
}

async function logNode(runId, nodeId, nodeType, status, input, output, error, duration) {
  try {
    await db.query(
      `INSERT INTO workflow_node_logs (run_id, node_id, node_type, status, input, output, error, duration_ms, started_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
      [runId, nodeId, nodeType, status, input ? JSON.stringify(input) : null, output ? JSON.stringify(output) : null, error, duration]
    );
  } catch {}
}

async function updateNodeLog(runId, nodeId, status, output, error, duration) {
  try {
    await db.query(
      `UPDATE workflow_node_logs SET status=$3, output=$4, error=$5, duration_ms=$6, completed_at=NOW()
       WHERE run_id=$1 AND node_id=$2`,
      [runId, nodeId, status, output ? JSON.stringify(output) : null, error, duration]
    );
  } catch {}
}

module.exports = { execute, runDueCronWorkflows };
