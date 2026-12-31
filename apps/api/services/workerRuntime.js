/**
 * workerRuntime — wrap Cloudflare Worker code (wrangler-style, `export default
 * { fetch(request, env) }`) so it runs on GenofX serverless with NATIVE-FEELING
 * bindings:
 *
 *   vars           → env.<VAR> literal values
 *   d1_databases   → env.<BINDING>.prepare(sql).bind(...).first()/all()/run()
 *                    — implemented on the SQLite→NoSQL translator endpoint
 *   r2_buckets     → env.<BINDING>.get/put/delete/head/list — R2-shaped object storage
 *   kv_namespaces  → env.<BINDING>.get/put/delete/list — backed by a NoSQL collection
 *   durable_objects → throws a precise "not yet supported" error
 *
 * The wrapper reuses the function runtime's conventions (GENOFX_USER_TOKEN,
 * GENOFX_API injected as env by the deploy service; `__genofxUserHandler`
 * is what the Lambda wrapper calls with (request, bindings)).
 */

/** Normalize worker ESM exports into reachable bindings (functions do the same). */
function normalizeWorkerExports(code) {
  return String(code || '')
    // Node built-ins stay external in the bundle (nodejs_compat); the Lambda wrapper is CommonJS, so turn them into require().
    .replace(/import\s+\*\s+as\s+([\w$]+)\s+from\s+"([^"]+)";?/g, 'const $1 = require("$2");')
    .replace(/import\s*\{([^}]*)\}\s*from\s+"([^"]+)";?/g, (m, names, mod) => 'const {' + names.replace(/\s+as\s+/g, ': ') + '} = require("' + mod + '");')
    .replace(/import\s+([\w$]+)\s+from\s+"([^"]+)";?/g, 'const $1 = require("$2");')
    // esbuild ESM bundles end with `export { entry as default };`
    .replace(/export\s*\{\s*([\w$]+)\s+as\s+default\s*,?\s*\};?/, 'const __workerExport = $1;')
    .replace(/export\s*\{[^}]*\};?/g, '')
    .replace(/export\s+default\s+async\s+function\s+(\w+)?/, 'const __workerFn = async function')
    .replace(/export\s+default\s+function\s+(\w+)?/, 'const __workerFn = function')
    .replace(/export\s+default\s+/, 'const __workerExport = ')
    .replace(/export\s+(const|let|var|function|class)/g, '$1');
}

/**
 * Build the full wrapped source for Lambda.
 * @param {string} userCode worker source (ESM)
 * @param {object} config parsed wrangler.toml
 */
// Static assets (Workers [assets]): files embedded as base64, served before the Worker unless run_worker_first.
// Text assets only for now: the Lambda response path carries text bodies. Binary assets fail the build.
function buildAssetsJs(a) {
  if (!a) return { defs: 'const __assetsOn = false; const __runFirst = false; const __ASSET_FILES = {}; const __ASSET_NF = "none";\nfunction __assetLookup() { return null; }' };
  const pats = a.runFirst === true ? ['/*'] : (Array.isArray(a.runFirst) ? a.runFirst : []);
  const rf = pats.map((raw) => { const s = String(raw); const neg = s[0] === '!'; const p = neg ? s.slice(1) : s;
    return { n: neg, r: '^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$' }; });
  const files = JSON.stringify(a.files);
  const nf = JSON.stringify(a.notFound || 'none');
  return { defs: `const __assetsOn = true; const __RF = ${JSON.stringify(rf)}; const __ASSET_FILES = ${files}; const __ASSET_NF = ${nf};
function __runFirstFor(p) { let hit = false; for (const x of __RF) { if (new RegExp(x.r).test(p)) { if (x.n) return false; hit = true; } } return hit; }
function __assetLookup(pathname, method, nav) {
  if (method !== 'GET' && method !== 'HEAD') return null;
  let f = __ASSET_FILES[pathname] || (pathname.endsWith('/') ? __ASSET_FILES[pathname + 'index.html'] : __ASSET_FILES[pathname + '/index.html']);
  if (!f && __ASSET_NF === 'single-page-application' && nav && !/\\.[a-z0-9]+$/i.test(pathname)) f = __ASSET_FILES['/index.html'];
  if (!f) return null;
  return new Response(Buffer.from(f.b, 'base64'), { headers: { 'Content-Type': f.t } });
}` };
}

function buildWorkerSource(userCode, config, assets) {
  const assetsJs = buildAssetsJs(assets);
  const bindingDecls = [];
  const d1 = Array.isArray(config.d1_databases) ? config.d1_databases : [];
  const r2 = Array.isArray(config.r2_buckets) ? config.r2_buckets : [];
  const kv = Array.isArray(config.kv_namespaces) ? config.kv_namespaces : [];
  const qProducers = (config.queues && Array.isArray(config.queues.producers)) ? config.queues.producers : [];
  const services = Array.isArray(config.services) ? config.services : [];
  const vars = config.vars && typeof config.vars === 'object' ? config.vars : {};

  for (const d of d1) if (d.binding) bindingDecls.push(`__env[${JSON.stringify(d.binding)}] = __makeD1(${JSON.stringify(d.database_name || d.binding)});`);
  // secrets_store_secrets: env.<BINDING>.get() reads the secret the function was given (set in GenofX; not in the file)
  const secretsDecl = Array.isArray(config.secrets) ? config.secrets : (Array.isArray(config.secrets_store_secrets) ? config.secrets_store_secrets : []);
  for (const sc of secretsDecl) if (sc.binding && sc.secret_name) bindingDecls.push(`__env[${JSON.stringify(sc.binding)}] = { get: async () => (typeof process !== "undefined" && process.env[${JSON.stringify(sc.secret_name)}]) || null };`);
  for (const b of r2) if (b.binding) bindingDecls.push(`__env[${JSON.stringify(b.binding)}] = __makeR2(${JSON.stringify(b.bucket || b.bucket_name || b.binding)});`);
  for (const k of kv) if (k.binding) bindingDecls.push(`__env[${JSON.stringify(k.binding)}] = __makeKV(${JSON.stringify(k.id || k.binding)});`);
  for (const qp of qProducers) if (qp.binding) bindingDecls.push(`__env[${JSON.stringify(qp.binding)}] = __makeQueue(${JSON.stringify(qp.queue || qp.binding)});`);
  for (const sv of services) if (sv.binding) bindingDecls.push(`__env[${JSON.stringify(sv.binding)}] = __makeServiceBinding(${JSON.stringify(sv.__targetId)});`);

  const varsJson = JSON.stringify(vars);
  const durable = config.durable_objects && JSON.stringify(config.durable_objects);

  // Workers globals missing in the Lambda Node runtime. caches.default = the Cache API as an always-miss cache (valid behaviour).
  const __htmlRewriterSrc = require("fs").readFileSync(require("path").join(__dirname, "worker-htmlrewriter.txt"), "utf8");
  return `// ─── Workers globals ───
${__htmlRewriterSrc}
if (typeof caches === "undefined") {
  // always-miss cache: every method the Cache API has (Hono's cache middleware calls caches.open first)
  const __miss = { match: async () => undefined, put: async () => undefined, add: async () => undefined, addAll: async () => undefined, delete: async () => false, keys: async () => [] };
  globalThis.caches = { default: __miss, open: async () => __miss, has: async () => false, delete: async () => false, keys: async () => [], match: async () => undefined };
}
${normalizeWorkerExports(userCode)}

// ─── GenofX Workers runtime (auto-generated) ─────────────────────────────────
// NOTE: the Lambda bundle is CommonJS — the deploy service injects the user's service
// token via process.env.GENOFX_USER_TOKEN (same as function bindings), NOT as a global.
const __API = process.env.GENOFX_API_URL || 'https://api.genofx.com';
const __TOKEN = process.env.GENOFX_USER_TOKEN || '';

async function __api(path, options = {}) {
  const res = await fetch(__API + path, { ...options, headers: { Authorization: 'Bearer ' + __TOKEN, 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || ('API ' + res.status)); e.status = res.status; throw e; }
  return data;
}

// D1-shaped database binding (SQLite over the NoSQL store)
function __makeD1(dbName) {
  const run = async (sql, params) => {
    const d = await __api('/api/db/' + encodeURIComponent(dbName) + '/sql', { method: 'POST', body: JSON.stringify({ sql, params: params || [] }) });
    return d;
  };
  const makeChain = (sql, params) => ({
    bind: (...args) => makeChain(sql, args),
    first: async () => (await run(sql, params)).results?.[0] ?? null,
    all: async () => { const d = await run(sql, params); return { success: true, results: d.results || [], meta: { duration: d.durationMs || 0, changes: d.changes || 0, rows_read: d.rows_read || 0, rows_written: 0 } }; },
    run: async () => {
      const d = await run(sql, params);
      return { success: true, meta: { changes: d.changes ?? d.statements?.reduce((s, x) => s + (x.changes || 0), 0) ?? 0, duration_ms: d.durationMs ?? 0 } };
    },
  });
  return { prepare: (sql) => makeChain(sql, []), batch: async (stmts) => { const out = []; for (const s of stmts || []) out.push(await s.run()); return out; }, exec: async (sql) => run(sql) };
}

// R2-shaped bucket binding (object storage)
function __makeR2(bucket) {
  const prefix = 'workers/' + bucket + '/';
  return {
    get: async (key) => {
      try { const d = await __api('/api/drive/file?path=' + encodeURIComponent(prefix + key)); const body = d.content != null ? d.content : d; return { ok: true, bodyUsed: false, async text() { return typeof body === 'string' ? body : JSON.stringify(body); }, async json() { return typeof body === 'string' ? JSON.parse(body) : body; } }; }
      catch (e) { if (e.status === 404) return null; throw e; }
    },
    put: async (key, value) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      await __api('/api/drive/upload-json', { method: 'POST', body: JSON.stringify({ path: prefix, name: String(key).replace(/^\\/+/, ''), content: Buffer.from(text).toString('base64'), contentType: 'text/plain' }) });
      return { ok: true };
    },
    delete: async (key) => { try { await __api('/api/drive/delete?path=' + encodeURIComponent(prefix + key)); } catch {} return { ok: true }; },
    head: async (key) => { try { await __api('/api/drive/file?path=' + encodeURIComponent(prefix + key)); return { ok: true }; } catch (e) { return e.status === 404 ? null : null; } },
    list: async () => { try { const d = await __api('/api/drive/list?path=' + encodeURIComponent(prefix)); return { objects: (d.files || d.data || d || []).map(f => ({ key: (f.name || f.path || '').replace(prefix, '') })) }; } catch { return { objects: [] }; } },
  };
}

// Queue producer binding (Cloudflare Queues semantics: env.BINDING.send / sendBatch)
function __makeQueue(queueName) {
  const sendApi = async (bodies) => {
    const res = await fetch(__API + '/api/queues/' + encodeURIComponent(queueName) + '/send', {
      method: 'POST', headers: { Authorization: 'Bearer ' + __TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bodies }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || ('queue send ' + res.status));
    return d;
  };
  return {
    send: async (body) => (await sendApi([body])).ids?.[0] ?? undefined,
    sendBatch: async (bodies) => sendApi(Array.isArray(bodies) ? bodies : [bodies]),
  };
}

// Service binding (env.BINDING.fetch(request) -> the OTHER worker, no public URL needed)
function __makeServiceBinding(targetWorkerId) {
  return {
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? new URL(input) : new URL(input.url);
      const method = (init && init.method) || (typeof input === 'object' && input.method) || 'GET';
      const headers = new Headers((init && init.headers) || (typeof input === 'object' && input.headers) || {});
      headers.set('X-Forwarded-Host', url.hostname);
      const res = await fetch(__API + '/api/functions/public-invoke/' + targetWorkerId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GenofX-Internal': 'service-binding' },
        body: JSON.stringify({
          method,
          path: url.pathname,
          query: Object.fromEntries(url.searchParams.entries()),
          headers: Object.fromEntries(headers.entries()),
          body: (init && init.body) || (typeof input === 'object' && input.body) || null,
        }),
      });
      const d = await res.json().catch(() => ({}));
      return new Response(d.body ?? '', { status: d.statusCode || 200, headers: d.headers || { 'Content-Type': 'text/plain' } });
    },
  };
}

// KV binding: the KV service (Postgres-backed namespaces, /api/kv). Same methods as Workers KV.
function __makeKV(nsId) {
  const base = __API + '/api/kv/namespaces/' + encodeURIComponent(nsId);
  const auth = { Authorization: 'Bearer ' + __TOKEN };
  const enc = (k) => encodeURIComponent(String(k));
  const decodeAs = async (res, type) => {
    if (res.status === 404) return null;
    if (!res.ok) { const e = new Error('KV ' + res.status); e.status = res.status; throw e; }
    if (type === 'json') return res.json();
    if (type === 'arrayBuffer') return res.arrayBuffer();
    if (type === 'stream') return res.body;
    return res.text();
  };
  return {
    get: async (key, opts) => {
      const type = typeof opts === 'string' ? opts : (opts && opts.type) || 'text';
      return decodeAs(await fetch(base + '/values/' + enc(key), { headers: auth }), type);
    },
    getWithMetadata: async (key, opts) => {
      const value = await (typeof opts === 'string' ? decodeAs(await fetch(base + '/values/' + enc(key), { headers: auth }), opts) : decodeAs(await fetch(base + '/values/' + enc(key), { headers: auth }), 'text'));
      return { value, metadata: null };
    },
    put: async (key, value, opts) => {
      const q = new URLSearchParams();
      if (opts && opts.expirationTtl) q.set('expirationTtl', String(opts.expirationTtl));
      if (opts && opts.expiration) q.set('expiration', String(opts.expiration));
      const isStr = typeof value === 'string';
      const body = isStr ? value : (value instanceof ArrayBuffer || ArrayBuffer.isView(value) ? value : JSON.stringify(value));
      const ct = isStr ? 'text/plain; charset=utf-8' : (body === value ? 'application/octet-stream' : 'application/json');
      const res = await fetch(base + '/values/' + enc(key) + (q.toString() ? '?' + q : ''), { method: 'PUT', headers: { ...auth, 'Content-Type': ct }, body });
      if (!res.ok) { const e = new Error('KV put ' + res.status); e.status = res.status; throw e; }
    },
    delete: async (key) => { await fetch(base + '/values/' + enc(key), { method: 'DELETE', headers: auth }); },
    list: async (opts) => {
      const q = new URLSearchParams();
      if (opts && opts.prefix) q.set('prefix', opts.prefix);
      if (opts && opts.limit) q.set('limit', String(opts.limit));
      if (opts && opts.cursor) q.set('cursor', opts.cursor);
      const res = await fetch(base + '/keys' + (q.toString() ? '?' + q : ''), { headers: auth });
      const d = await res.json().catch(() => ({}));
      return { keys: d.keys || [], list_complete: !!d.list_complete, cursor: d.cursor || undefined };
    },
  };
}

// env assembly
// The function's own variables and secrets (set in GenofX) reach env. They override the wrangler [vars] defaults.
// The platform internals (AWS_*, LAMBDA_*, GENOFX_*) are not passed to user code.
function __userEnv(bindings) {
  const src = (bindings && bindings.env) || {};
  const out = {};
  for (const k of Object.keys(src)) { if (/^(AWS_|LAMBDA_|GENOFX_|_)/.test(k)) continue; out[k] = src[k]; }
  return out;
}
async function __buildEnv() {
  const __env = { ...(typeof __workerVars !== 'undefined' ? __workerVars : {}) };
  ${bindingDecls.join('\n  ')}
  return __env;
}
const __workerVars = ${varsJson};
${durable ? `throw new Error('durable_objects are not supported on GenofX Workers yet — remove the durable_objects block from wrangler.toml or contact us.');` : ''}

${assetsJs.defs}
// The handler the GenofX function runtime calls: (request, bindings) -> result
const __genofxUserHandler = async function (request, bindings) {
  const env = Object.assign(await __buildEnv(), __userEnv(typeof bindings !== 'undefined' ? bindings : null));
  const __mod = (typeof __workerExport !== 'undefined') ? __workerExport : ((typeof __workerFn !== 'undefined') ? { fetch: __workerFn } : ((typeof __genofxListenerFetch === 'function' && globalThis.__genofxFetchListeners && globalThis.__genofxFetchListeners.length) ? { fetch: __genofxListenerFetch } : null));
  if (!__mod || typeof __mod.fetch !== 'function') { return { statusCode: 500, body: JSON.stringify({ error: 'Worker must export default { fetch(request, env) }' }), headers: { 'Content-Type': 'application/json' } }; }
  // The function runtime gives a relative path; Workers need an absolute URL.
  // The dispatch worker forwards the original host in x-forwarded-host.
  const __hdrs = request.headers || {};
  const __host = __hdrs['x-forwarded-host'] || __hdrs['X-Forwarded-Host'] || __hdrs.host || __hdrs.Host || 'function.genofx.com';
  const __path = request.url && String(request.url).startsWith('/') ? request.url : '/' + (request.url || '');
  // query string: url.searchParams must work in the worker — rebuild it from the parsed query object
  const __qs = request.query && Object.keys(request.query).length ? '?' + new URLSearchParams(request.query).toString() : '';
  const __url = 'https://' + __host + __path + __qs;
  const req = new Request(__url, { method: request.method, headers: new Headers(__hdrs), body: request.body || undefined });
  const __pathname = new URL(__url).pathname;
  let res = (__assetsOn && !__runFirstFor(__pathname)) ? __assetLookup(__pathname, req.method, (req.headers.get('sec-fetch-mode') === 'navigate') || (req.headers.get('accept') || '').includes('text/html')) : null;
  if (!res) res = await __mod.fetch(req, env, { waitUntil: () => {}, passThroughOnException: () => {} });
  // CONTRACT: fetch() returns a Response (the Cloudflare contract). A plain object
  // (the GenofX function style) is tolerated and normalized HERE — the single point
  // — into a JSON Response so no other layer ever guesses the shape.
  if (res && typeof res === 'object' && typeof res.text === 'function') {
    const text = await res.text();
    const headers = {}; res.headers && res.headers.forEach ? res.headers.forEach((v, k) => { headers[k] = v; }) : null;
    return { statusCode: res.status, body: text, headers: { ...headers, ...(headers['content-type'] ? {} : { 'Content-Type': 'text/plain' }) } };
  }
  // Plain object return → JSON response (compat with function-style returns)
  return { statusCode: res.statusCode || res.status || 200, body: typeof res.body === 'string' ? res.body : JSON.stringify(res.body || res), headers: { 'Content-Type': 'application/json' } };
};

// Queue consumer: the platform poller invokes the Lambda with
// { queueBatch: { queue, messages: [{id, timestamp, body, attempts}] } }.
// Routes to the worker's queue(batch, env) export. Throwing = retryAll.
const __genofxQueueHandler = async function (queueBatch) {
  const env = Object.assign(await __buildEnv(), __userEnv(typeof bindings !== 'undefined' ? bindings : null));
  const __mod = (typeof __workerExport !== 'undefined') ? __workerExport : ((typeof __workerFn !== 'undefined') ? { fetch: __workerFn } : null);
  if (!__mod || typeof __mod.queue !== 'function') {
    throw new Error('This worker consumes queues but does not export a queue(batch, env) handler. Add: export default { async fetch() {}, async queue(batch, env) {} }');
  }
  const batch = {
    queue: queueBatch.queue,
    messages: (queueBatch.messages || []).map(m => ({
      id: m.id, timestamp: m.timestamp, body: m.body, attempts: m.attempts,
      ack() {}, ackAll() {}, retry() {}, retryAll() {},
    })),
  };
  batch.ackAll = () => {}; batch.retryAll = () => {};
  await __mod.queue(batch, env, { waitUntil: () => {}, passThroughOnException: () => {} });
  return { statusCode: 200, body: '{}' };
};

// Cron trigger: wrangler triggers.crons -> EventBridge rule invokes the Lambda with
// { cron: true, scheduledTime }. Routes to the worker's scheduled() export.
const __genofxScheduledHandler = async function (scheduledTime) {
  const env = Object.assign(await __buildEnv(), __userEnv(typeof bindings !== 'undefined' ? bindings : null));
  const __mod = (typeof __workerExport !== 'undefined') ? __workerExport : ((typeof __workerFn !== 'undefined') ? { fetch: __workerFn } : null);
  if (!__mod || typeof __mod.scheduled !== 'function') {
    return { statusCode: 500, body: JSON.stringify({ error: "This worker has cron triggers but does not export a scheduled(event, env, ctx) handler. Add: export default { async fetch() {}, async scheduled(event, env, ctx) {} }" }) };
  }
  const __t0 = Date.now();
  const event = { scheduledTime: scheduledTime || new Date().toISOString(), cron: true };
  try { await __mod.scheduled(event, env, { waitUntil: () => {}, passThroughOnException: () => {} }); }
  finally {
    // bill this run: one request plus the GB-seconds it took (service token = owner)
    try { await fetch(__API + '/api/functions/meter-cron', { method: 'POST', headers: { Authorization: 'Bearer ' + __TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ durationMs: Date.now() - __t0 }) }); } catch {}
  }
  return { statusCode: 200, body: '{}' };
};
`;
}

/**
 * The binding map: exactly what the user's wrangler.toml binds, and which
 * GenofX service backs each binding. Displayed Cloudflare-style in the UI.
 */
function bindingMap(config) {
  const map = [];
  const d1 = Array.isArray(config.d1_databases) ? config.d1_databases : [];
  const r2 = Array.isArray(config.r2_buckets) ? config.r2_buckets : [];
  const kv = Array.isArray(config.kv_namespaces) ? config.kv_namespaces : [];
  for (const d of d1) map.push({ binding: d.binding, type: 'D1 (SQLite)', target: d.database_name || d.binding, service: 'Database (NoSQL via SQL translator)' });
  for (const b of r2) map.push({ binding: b.binding, type: 'R2 bucket', target: b.bucket || b.bucket_name || b.binding, service: 'Object Storage (R2)' });
  for (const k of kv) map.push({ binding: k.binding, type: 'KV namespace', target: k.id || k.binding, service: 'Database (KV collection)' });
  for (const qp of (config.queues && Array.isArray(config.queues.producers) ? config.queues.producers : []))
    map.push({ binding: qp.binding, type: 'Queue producer', target: qp.queue || qp.binding, service: 'GenofX Queues' });
  for (const qc of (config.queues && Array.isArray(config.queues.consumers) ? config.queues.consumers : []))
    map.push({ binding: 'queue()', type: 'Queue consumer', target: qc.queue, service: 'GenofX Queues (batch: ' + (qc.max_batch_size || 10) + ')' });
  for (const sv of (Array.isArray(config.services) ? config.services : []))
    map.push({ binding: sv.binding, type: 'Service binding', target: sv.service, service: 'Workers (worker-to-worker)' });
  const vars = config.vars && typeof config.vars === 'object' ? config.vars : {};
  for (const [k, v] of Object.entries(vars)) map.push({ binding: k, type: 'Var', target: typeof v === 'object' ? JSON.stringify(v) : String(v), service: 'Environment variable' });
  if (config.durable_objects) map.push({ binding: 'durable_objects', type: 'Durable Objects', target: '—', service: 'NOT SUPPORTED yet' });
  return map;
}

module.exports = { buildWorkerSource, bindingMap, normalizeWorkerExports };