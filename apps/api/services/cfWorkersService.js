/**
 * Cloudflare Workers for Platforms — Function deployment & invocation
 *
 * Uses the CF API to:
 *   1. Deploy user code as isolated Workers in a dispatch namespace
 *   2. Invoke functions via the dispatch namespace routing
 *   3. Delete functions when removed
 *
 * Architecture:
 *   - Dispatch namespace: "genofx-functions" (holds all user Workers)
 *   - Each function becomes a Worker script named: fn-{userId}-{slug}
 *   - A dispatch Worker routes: function.genofx.com/{function-id} → correct user Worker
 *   - Run executions also go through Workers (ephemeral, not stored as scripts)
 *
 * API Reference: https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/
 */

const { INFRA } = require('../config/plans');
const { log } = require('../utils/logger');

const CF_ACCOUNT_ID = INFRA.cf_account_id;
const CF_API_TOKEN = process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '';
const DISPATCH_NAMESPACE = INFRA.cf_dispatch_namespace || 'genofx-functions';
const CF_API_BASE = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}`;

/**
 * Make authenticated CF API request
 */
async function cfApi(path, options = {}) {
  const url = path.startsWith('http') ? path : `${CF_API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${CF_API_TOKEN}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const data = await res.json();
  if (!data.success && data.errors?.length) {
    const err = new Error(data.errors[0].message || 'CF API error');
    err.code = data.errors[0].code;
    throw err;
  }
  return data;
}

/**
 * Ensure the dispatch namespace exists (idempotent)
 */
async function ensureNamespace() {
  try {
    await cfApi(`/workers/dispatch/namespaces`, {
      method: 'POST',
      body: JSON.stringify({ name: DISPATCH_NAMESPACE }),
    });
  } catch (e) {
    // 10090 = namespace already exists — that's fine
    if (e.code !== 10090) {
      log.warn('[CF Workers] Namespace creation failed (may already exist)', { error: e.message });
    }
  }
}

/**
 * Deploy a function as a Worker script in the dispatch namespace.
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {string} params.slug — function slug
 * @param {string} params.code — JavaScript/TypeScript source
 * @param {object} params.envVars — environment variables
 * @param {string} params.runtime — 'javascript' or 'typescript'
 * @returns {{ scriptName: string, url: string }}
 */
async function deployFunction({ userId, slug, code, envVars = {}, runtime = 'javascript' }) {
  const scriptName = `fn-${userId.slice(0, 8)}-${slug}`.replace(/[^a-z0-9-]/g, '-').slice(0, 63);

  // Wrap user code in a Workers-compatible handler
  const workerCode = wrapInWorkerHandler(code, runtime);

  // Build metadata with bindings (env vars + service bindings)
  const bindings = Object.entries(envVars).map(([name, value]) => ({
    type: 'plain_text',
    name,
    text: String(value),
  }));

  // Add service bindings based on genofx.toml config or defaults
  // R2 storage binding — users/{userId}/ namespace
  bindings.push({ type: 'r2_bucket', name: 'STORAGE', bucket_name: 'genofx-storage' });
  // KV namespace binding
  bindings.push({ type: 'kv_namespace', name: 'KV', namespace_id: process.env.CF_KV_NAMESPACE_ID || '' });

  // Deploy using multipart form (required for Workers)
  const formData = new FormData();
  formData.append('metadata', JSON.stringify({
    main_module: 'index.js',
    bindings,
    compatibility_date: '2024-01-01',
  }));
  formData.append('index.js', new Blob([workerCode], { type: 'application/javascript+module' }), 'index.js');

  // Upload to dispatch namespace
  const res = await fetch(
    `${CF_API_BASE}/workers/dispatch/namespaces/${DISPATCH_NAMESPACE}/scripts/${scriptName}`,
    {
      method: 'PUT',
      headers: { 'Authorization': `Bearer ${CF_API_TOKEN}` },
      body: formData,
    }
  );

  const data = await res.json();
  if (!data.success) {
    const errMsg = data.errors?.[0]?.message || 'Deploy failed';
    throw new Error(errMsg);
  }

  const url = `https://function.genofx.com/${scriptName}`;
  log.info('[CF Workers] Function deployed', { scriptName, userId, slug });
  return { scriptName, url };
}

/**
 * Delete a deployed function
 */
async function deleteFunction(scriptName) {
  try {
    await cfApi(`/workers/dispatch/namespaces/${DISPATCH_NAMESPACE}/scripts/${scriptName}`, {
      method: 'DELETE',
    });
    log.info('[CF Workers] Function deleted', { scriptName });
  } catch (e) {
    log.warn('[CF Workers] Delete failed', { scriptName, error: e.message });
  }
}

/**
 * Invoke a function via HTTP (through the dispatch Worker)
 * For internal invocations (from Jobs), we call the script directly via CF API.
 *
 * @param {string} scriptName
 * @param {object} payload — request body to send to the function
 * @returns {{ status: number, body: any, duration_ms: number }}
 */
async function invokeFunction(scriptName, payload = {}) {
  const start = Date.now();
  try {
    // Direct invocation via service binding would be faster, but for now use HTTP
    const url = `https://function.genofx.com/${scriptName}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.text();
    const duration = Date.now() - start;
    let parsed;
    try { parsed = JSON.parse(body); } catch { parsed = body; }
    return { status: res.status, body: parsed, duration_ms: duration };
  } catch (e) {
    return { status: 500, body: { error: e.message }, duration_ms: Date.now() - start };
  }
}

/**
 * Execute code once (Run service) — deploys a temporary Worker, invokes it, deletes it
 * For quick executions (<30s), this is faster than spinning up a container.
 *
 * @param {string} userId
 * @param {string} code
 * @param {string} runtime
 * @param {string} stdin — input data
 * @returns {{ output: string, exit_code: number, duration_ms: number }}
 */
async function executeOnce(userId, code, runtime = 'javascript', stdin = '') {
  const execId = `run-${userId.slice(0, 8)}-${Date.now()}`;
  const start = Date.now();

  // Wrap code to capture console.log output
  const wrappedCode = `
export default {
  async fetch(request) {
    const logs = [];
    const origLog = console.log;
    console.log = (...args) => logs.push(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '));
    
    try {
      const stdin = ${JSON.stringify(stdin)};
      ${code}
    } catch (e) {
      logs.push('Error: ' + e.message);
      return new Response(JSON.stringify({ output: logs.join('\\n'), exit_code: 1 }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    
    console.log = origLog;
    return new Response(JSON.stringify({ output: logs.join('\\n'), exit_code: 0 }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}`;

  try {
    // Deploy temp script
    const formData = new FormData();
    formData.append('metadata', JSON.stringify({
      main_module: 'index.js',
      compatibility_date: '2024-01-01',
    }));
    formData.append('index.js', new Blob([wrappedCode], { type: 'application/javascript+module' }), 'index.js');

    const deployRes = await fetch(
      `${CF_API_BASE}/workers/dispatch/namespaces/${DISPATCH_NAMESPACE}/scripts/${execId}`,
      {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${CF_API_TOKEN}` },
        body: formData,
      }
    );
    const deployData = await deployRes.json();
    if (!deployData.success) throw new Error(deployData.errors?.[0]?.message || 'Deploy failed');

    // Invoke
    // Small delay for propagation
    await new Promise(r => setTimeout(r, 500));
    const invokeRes = await fetch(`https://function.genofx.com/${execId}`, { method: 'POST' });
    const result = await invokeRes.json();

    // Delete temp script (non-blocking)
    deleteFunction(execId).catch(() => {});

    return {
      output: result.output || '',
      exit_code: result.exit_code ?? 0,
      duration_ms: Date.now() - start,
    };
  } catch (e) {
    // Cleanup on failure
    deleteFunction(execId).catch(() => {});
    return { output: `Error: ${e.message}`, exit_code: 1, duration_ms: Date.now() - start };
  }
}

/**
 * Wrap user code in a CF Workers-compatible ESM handler
 */
function wrapInWorkerHandler(code, runtime) {
  // If code already exports a default handler, use as-is
  if (code.includes('export default') || code.includes('addEventListener')) {
    return code;
  }

  // Otherwise wrap in a fetch handler that runs the code and returns result
  return `
export default {
  async fetch(request, env) {
    const logs = [];
    const origLog = console.log;
    console.log = (...args) => logs.push(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' '));
    
    let body = null;
    try { body = await request.json(); } catch {}
    
    try {
      // User environment variables available via env object
      const payload = body;
      ${code}
    } catch (e) {
      console.log = origLog;
      return new Response(JSON.stringify({ error: e.message, logs: logs.join('\\n') }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    
    console.log = origLog;
    return new Response(JSON.stringify({ result: 'ok', logs: logs.join('\\n') }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}`;
}

module.exports = {
  ensureNamespace,
  deployFunction,
  deleteFunction,
  invokeFunction,
  executeOnce,
};
