/**
 * mcpRoutes.js — GenofX MCP (Model Context Protocol) server.  Mounted at /api/mcp.
 *
 * One JSON-RPC 2.0 endpoint (POST /api/mcp) exposing the user's GenofX product
 * capabilities as MCP tools: functions, pages, database, storage/files, email (send-only),
 * hosting, jobs, secrets, domains, AI projects. EXCLUDES billing/credits, account/profile,
 * auth, and team/admin — those are "general/legal" acts, intentionally not automatable.
 *
 * Auth: the caller's GenofX JWT (same token the dashboard uses), sent as
 * `Authorization: Bearer <token>`. Each tool simply proxies to the already-authenticated
 * REST route in-process, so there is ZERO re-implementation and the exact same validation,
 * ownership checks, rate limits and plan limits apply. A tool is literally {method, path}.
 *
 * GET /api/mcp returns human-readable discovery (for the Settings connection panel).
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');

const PORT = process.env.PORT || 5000;
const SELF = `http://127.0.0.1:${PORT}`;

// ─── Tool catalog ─────────────────────────────────────────────────────────────
// Each tool maps to an existing REST route. `path` may contain {placeholders} filled
// from the call args; remaining args become the JSON body (for write methods) or query
// (for GET). This is the entire surface — add a row to expose more, never bypass auth.
const TOOLS = [
  // Functions (serverless)
  { name: 'functions_list',   method: 'GET',    path: '/api/functions',            desc: 'List all your serverless functions.' },
  { name: 'functions_get',    method: 'GET',    path: '/api/functions/{id}',       desc: 'Get one function by id.', params: ['id'] },
  { name: 'functions_create', method: 'POST',   path: '/api/functions',            desc: 'Create+deploy a function. Body: {name, code, runtime?, route?, cron?}.' },
  { name: 'functions_update', method: 'PATCH',  path: '/api/functions/{id}',       desc: 'Update a function. Body: {code?, name?, env_vars?}.', params: ['id'] },
  { name: 'functions_delete', method: 'DELETE', path: '/api/functions/{id}',       desc: 'Delete a function.', params: ['id'] },
  { name: 'functions_invoke', method: 'POST',   path: '/api/functions/{id}/invoke',desc: 'Invoke a function with a JSON payload.', params: ['id'] },

  // Pages (static sites)
  { name: 'pages_list',    method: 'GET',    path: '/api/pages/sites',            desc: 'List your published static sites.' },
  { name: 'pages_get',     method: 'GET',    path: '/api/pages/sites/{id}',       desc: 'Get one site.', params: ['id'] },
  { name: 'pages_deploy',  method: 'POST',   path: '/api/pages/sites/{id}/deploy',desc: 'Trigger a deploy for a site.', params: ['id'] },
  { name: 'pages_delete',  method: 'DELETE', path: '/api/pages/sites/{id}',       desc: 'Delete a site.', params: ['id'] },

  // Database (R2-backed collections)
  { name: 'db_list',          method: 'GET',    path: '/api/db',                                  desc: 'List databases/collections.' },
  { name: 'db_list_docs',     method: 'GET',    path: '/api/db/{dbName}/{collection}',            desc: 'List documents in a collection.', params: ['dbName', 'collection'] },
  { name: 'db_create_doc',    method: 'POST',   path: '/api/db/{dbName}/{collection}',            desc: 'Create a document. Extra args = the doc body.', params: ['dbName', 'collection'] },
  { name: 'db_update_doc',    method: 'PUT',    path: '/api/db/{dbName}/{collection}/{id}',       desc: 'Update a document.', params: ['dbName', 'collection', 'id'] },
  { name: 'db_delete_doc',    method: 'DELETE', path: '/api/db/{dbName}/{collection}/{id}',       desc: 'Delete a document.', params: ['dbName', 'collection', 'id'] },

  // Storage / files (R2 drive)
  { name: 'files_list',   method: 'GET',    path: '/api/drive/list',     desc: 'List stored files (query: prefix?). Same storage as files_upload.' },
  { name: 'files_upload', method: 'POST',   path: '/api/drive/upload-json', desc: 'Upload a file to storage. Body: {path?, name, content (base64), contentType?}. Agent-friendly file transfer between services.' },
  { name: 'files_delete', method: 'DELETE', path: '/api/drive/delete',   desc: 'Delete a stored file by its path (as returned by files_upload / files_list).', params: [] },

  // Email (send-only)

  // Hosting (real apps on *.genofx.app)
  { name: 'hosting_list',    method: 'GET',  path: '/api/hosting/apps',            desc: 'List your hosted apps.' },
  { name: 'hosting_get',     method: 'GET',  path: '/api/hosting/apps/{id}',       desc: 'Get one hosted app.', params: ['id'] },
  { name: 'hosting_create',  method: 'POST', path: '/api/hosting/apps',            desc: 'Deploy an app. Body: {source_type, git_repo?|docker_image?, name?, ...}.' },
  { name: 'hosting_redeploy',method: 'POST', path: '/api/hosting/apps/{id}/deploy',desc: 'Redeploy an app.', params: ['id'] },
  { name: 'hosting_sleep',   method: 'POST', path: '/api/hosting/apps/{id}/sleep', desc: 'Sleep an app (0 compute cost).', params: ['id'] },
  { name: 'hosting_wake',    method: 'POST', path: '/api/hosting/apps/{id}/wake',  desc: 'Wake a sleeping app.', params: ['id'] },
  { name: 'hosting_delete',  method: 'DELETE', path: '/api/hosting/apps/{id}', desc: 'Delete a hosted app (its container, route and records).', params: ['id'] },
  { name: 'hosting_logs',    method: 'GET',  path: '/api/hosting/apps/{id}/logs',  desc: 'Fetch app logs.', params: ['id'] },

  // Jobs (scheduled)
  { name: 'jobs_list',   method: 'GET',    path: '/api/jobs',           desc: 'List background/scheduled jobs.' },
  { name: 'jobs_create', method: 'POST',   path: '/api/jobs',           desc: 'Create a job. Body: {name, steps, cron?}.' },
  { name: 'jobs_run',    method: 'POST',   path: '/api/jobs/{id}/run',  desc: 'Run a job now.', params: ['id'] },
  { name: 'jobs_delete', method: 'DELETE', path: '/api/jobs/{id}',      desc: 'Delete a job.', params: ['id'] },

  // Secrets (KEY names + set; values never returned)
  { name: 'secrets_list', method: 'GET',    path: '/api/secrets',      desc: 'List your secret KEY names (masked, never plaintext).' },
  { name: 'secrets_set',  method: 'POST',   path: '/api/secrets',      desc: 'Set a secret. Body: {key, value, app_id?}. Returns masked.' },
  { name: 'secrets_delete',method: 'DELETE',path: '/api/secrets/{id}', desc: 'Delete a secret by id.', params: ['id'] },

  // Domains
  { name: 'domains_list', method: 'GET', path: '/api/domains', desc: 'List your custom domains.' },

  // AI projects

  // Pages — full lifecycle (create, upload, edge function)
  { name: 'pages_create',   method: 'POST', path: '/api/pages/sites',                    desc: 'Create a Pages site. Body: {name, slug, gitUrl?, buildCommand?, outputDir?, framework?}.' },
  { name: 'pages_upload',   method: 'POST', path: '/api/pages/sites/{id}/upload',         desc: 'Upload static files (base64) to a site. Body: {files:[{path, content(base64), contentType}]}.', params: ['id'] },
  { name: 'pages_edge_function', method: 'PUT', path: '/api/pages/sites/{id}/edge-function', desc: 'Attach one of your functions to serve at {site}.genofx.page/api/*. Body: {function_id}.', params: ['id'] },

  // Marketplace
  { name: 'marketplace_list',  method: 'GET',  path: '/api/marketplace',            desc: 'List marketplace apps (one-click deploy).' },
  { name: 'marketplace_get',   method: 'GET',  path: '/api/marketplace/{slug}',      desc: 'Get one marketplace app.', params: ['slug'] },
  { name: 'marketplace_deploy',method: 'POST', path: '/api/marketplace/{slug}/deploy', desc: 'Deploy a marketplace app. Body: {subdomain?, name?, ram_mb?}.', params: ['slug'] },

  // Email — sent log + send keys

  // Hosting — add a database to an existing app (compose upgrade)
  { name: 'hosting_add_database', method: 'POST', path: '/api/hosting/apps/{id}/add-database', desc: 'Add a Postgres database to a Docker app (upgrades it to a compose stack).', params: ['id'] },

  // Workers (Cloudflare-style, wrangler.toml + bindings)
  { name: 'workers_list',   method: 'GET',    path: '/api/workers',          desc: 'List your Workers (wrangler-style serverless apps).' },
  { name: 'workers_get',     method: 'GET',    path: '/api/workers/{id}',     desc: 'Get a Worker: code, config, and its binding map (which GenofX service backs each binding).', params: ['id'] },
  { name: 'workers_create', method: 'POST',   path: '/api/workers',          desc: 'Create + deploy a Worker. Body: {name, code, config} where config is wrangler.toml content or a parsed object (d1_databases, r2_buckets, kv_namespaces, vars).' },
  { name: 'workers_update', method: 'PUT',    path: '/api/workers/{id}',     desc: 'Update a Worker (code/config) and redeploy.', params: ['id'] },
  { name: 'workers_delete',  method: 'DELETE', path: '/api/workers/{id}',     desc: 'Delete a Worker.', params: ['id'] },
  { name: 'queue_list',    method: 'GET',    path: '/api/queues',              desc: 'List your message queues (depth + dead letters).' },
  { name: 'queue_create',  method: 'POST',   path: '/api/queues',              desc: 'Create a queue. Body: { name, consumer_worker_id?, max_batch_size?, max_retries? }' },
  { name: 'queue_send',    method: 'POST',   path: '/api/queues/{name}/send',  desc: 'Produce a message: body { body } or { bodies: [] }.', params: ['name'] },
  { name: 'queue_delete',  method: 'DELETE', path: '/api/queues/{name}',       desc: 'Delete a queue and its messages.', params: ['name'] },

  // Git provider builds (GHA / GitLab CI as build compute)
  { name: 'git_build_setup',   method: 'POST', path: '/api/git-build/setup',    desc: 'Inject a build workflow into a repo + set the deploy token secret. Body: {provider: github|gitlab, owner, repo or projectId, service: pages|function|hosting, framework, slug, name, buildCommand?, outputDir?, branch?}.' },
  { name: 'git_build_preview',  method: 'POST', path: '/api/git-build/preview', desc: 'Preview the generated workflow YAML without injecting. Body: {provider, service, framework, slug, name}.' },
  { name: 'git_build_templates', method: 'GET', path: '/api/git-build/templates', desc: 'List pre-built workflow templates per service+framework.' },

  // Documentation (agent/CLI access — public)
  { name: 'docs_list',  method: 'GET',  path: '/api/docs',        desc: 'List all GenofX documentation articles with titles + excerpts.' },
  { name: 'docs_get',   method: 'GET',  path: '/api/docs/{id}',   desc: 'Read one documentation article by id (full content).', params: ['id'] },
];

const TOOL_BY_NAME = new Map(TOOLS.map(t => [t.name, t]));

function mcpToolDefs() {
  return TOOLS.map(t => ({
    name: t.name,
    description: t.desc,
    inputSchema: {
      type: 'object',
      properties: Object.fromEntries((t.params || []).map(p => [p, { type: 'string' }])),
      required: t.params || [],
      additionalProperties: true, // extra args become body/query
    },
  }));
}

// Call an existing route in-process with the caller's token. Reuses all auth + validation.
async function callTool(tool, args, token, workspaceId) {
  args = args || {};
  let path = tool.path;
  const used = new Set();
  for (const p of (tool.params || [])) {
    if (args[p] == null) throw new Error(`missing required arg: ${p}`);
    path = path.replace(`{${p}}`, encodeURIComponent(String(args[p])));
    used.add(p);
  }
  const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !used.has(k)));
  const isWrite = tool.method !== 'GET' && tool.method !== 'DELETE';
  let url = SELF + path;
  const init = { method: tool.method, headers: { Authorization: `Bearer ${token}` } };
  // the file API is scoped to a workspace: the caller's header, or the account itself (the CLI's default)
  if (workspaceId) init.headers['x-workspace-id'] = String(workspaceId);
  // DELETE carries its arguments in the query string (e.g. DELETE /api/files?path=...)
  if (tool.method === 'DELETE' && Object.keys(rest).length) url += '?' + new URLSearchParams(rest).toString();
  if (isWrite) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(rest);
  } else if (Object.keys(rest).length) {
    url += '?' + new URLSearchParams(rest).toString();
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

// ─── JSON-RPC endpoint ─────────────────────────────────────────────────────────
// Without a token the client is told where to sign in (MCP OAuth discovery, RFC 9728).
const challenge = (req, res, next) => {
  if (!(req.header('Authorization') || '').startsWith('Bearer ')) {
    res.set('WWW-Authenticate', 'Bearer resource_metadata="https://api.genofx.com/.well-known/oauth-protected-resource"');
  }
  next();
};

router.post('/', challenge, requireAuth, async (req, res) => {
  const { id = null, method, params = {} } = req.body || {};
  const token = (req.header('Authorization') || '').replace('Bearer ', '');
  const reply = (result) => res.json({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => res.json({ jsonrpc: '2.0', id, error: { code, message } });

  try {
    if (method === 'initialize') {
      return reply({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'genofx', version: '1.0.0' },
      });
    }
    if (method === 'tools/list') {
      return reply({ tools: mcpToolDefs() });
    }
    if (method === 'tools/call') {
      const tool = TOOL_BY_NAME.get(params.name);
      if (!tool) return fail(-32602, `unknown tool: ${params.name}`);
      const out = await callTool(tool, params.arguments || {}, token, req.header('x-workspace-id') || req.user?.sub || req.user?.id);
      return reply({
        content: [{ type: 'text', text: JSON.stringify(out.data) }],
        isError: !out.ok,
      });
    }
    if (method === 'ping') return reply({});
    return fail(-32601, `method not found: ${method}`);
  } catch (e) {
    return fail(-32603, e.message);
  }
});

// Human-readable discovery for the Settings connection panel.
router.get('/', challenge, requireAuth, (req, res) => {
  res.json({
    server: 'genofx',
    transport: 'http (JSON-RPC 2.0)',
    endpoint: 'https://api.genofx.com/api/mcp',
    auth: 'OAuth 2.1 sign-in (MCP clients open a browser), or Authorization: Bearer <gfx_live_ token> for headless use',
    identity: 'GenofX is a cloud platform (functions, pages, hosting, database, email, workers) where the AI agent is a HARNESs OPERATOR: it answers questions, manages cloud resources, builds when asked, and deploys when asked — working WITH the user, not as a black-box builder. All services are accessible through this MCP, the CLI (genofx), and the dashboard.',
    excluded: ['billing', 'credits', 'account', 'profile', 'auth', 'team/admin'],
    tools: mcpToolDefs().map(t => ({ name: t.name, description: t.description })),
  });
});

module.exports = router;
