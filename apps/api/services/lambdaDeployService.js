const { ACCOUNT_ID } = require('../config/awsIdentity.js');
/**
 * Lambda Deploy Service — Multi-region function deployment
 *
 * Replaces cfWorkersService.js (Workers for Platforms).
 * Deploys user code as AWS Lambda functions across 5 regions.
 * Code stored in S3, routed via API Gateway at function.genofx.com/{id}.
 *
 * Regions: us-east-1, eu-west-1, ap-south-1, ap-northeast-1, sa-east-1
 * Timeout: 1 second
 * Memory: 128 MB
 * Runtime: nodejs20.x
 *
 * Bindings are injected as environment variables pointing to GenofX service APIs:
 *   GENOFX_API_URL = https://api.genofx.com
 *   GENOFX_USER_TOKEN = user's auth token (for calling /api/db, /api/drive, etc.)
 *   GENOFX_FUNCTION_ID = this function's ID
 *   GENOFX_USER_ID = owner user ID
 *   + any user-defined env vars from genofx.toml or UI
 */

const { LambdaClient, CreateFunctionCommand, UpdateFunctionCodeCommand, UpdateFunctionConfigurationCommand, DeleteFunctionCommand, InvokeCommand, GetFunctionCommand, GetFunctionConfigurationCommand } = require('@aws-sdk/client-lambda');

/** Decrypted secrets for a function (empty on any failure: a deploy must never break because of the store). */
async function secretEnvFor(userId, functionId) {
  try { return (await require('./secretsService').resolveEnvForFunction(userId, functionId)).env; } catch { return {}; }
}

/**
 * Re-apply env to a LIVE function after a secret changed: config-only update (no code redeploy, takes seconds).
 * Keeps platform vars, replaces user/secret vars with: function env_vars (plain config) < secrets (by scope).
 * @returns {{applied:boolean, keys:string[], reason?:string}}
 */
async function applyFunctionEnv(userId, functionId) {
  const db = require('../config/db');
  const f = (await db.query(`SELECT id, env_vars, status FROM user_functions WHERE id::text=$1 AND user_id=$2`, [String(functionId), String(userId)])).rows[0];
  if (!f) return { applied: false, keys: [], reason: 'not_found' };
  const lambda = getLambdaClient(PRIMARY_REGION);
  const FunctionName = `genofx-fn-${f.id}`;
  let current;
  try { current = await lambda.send(new GetFunctionConfigurationCommand({ FunctionName })); }
  catch (e) { if (e.name === 'ResourceNotFoundException') return { applied: false, keys: [], reason: 'not_deployed' }; throw e; }
  const keep = {};
  for (const [k, v] of Object.entries((current.Environment && current.Environment.Variables) || {})) if (/^(GENOFX_|NODE_ENV$)/.test(k)) keep[k] = v;
  let plain = {}; try { plain = typeof f.env_vars === 'string' ? JSON.parse(f.env_vars || '{}') : (f.env_vars || {}); } catch { plain = {}; }
  const vars = { ...plain, ...(await secretEnvFor(userId, f.id)), ...keep };
  for (const k of Object.keys(vars)) { if (vars[k] == null) delete vars[k]; else if (typeof vars[k] !== 'string') vars[k] = typeof vars[k] === 'object' ? JSON.stringify(vars[k]) : String(vars[k]); }
  for (let i = 0; i < 6; i++) {   // a function that is still updating answers ResourceConflict: retry briefly
    try { await lambda.send(new UpdateFunctionConfigurationCommand({ FunctionName, Environment: { Variables: vars } })); break; }
    catch (e) { if (e.name !== 'ResourceConflictException' || i === 5) throw e; await new Promise((r) => setTimeout(r, 2000)); }
  }
  return { applied: true, keys: Object.keys(vars).filter((k) => !keep[k]) };
}
const { log } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

// Regions for multi-region deployment (8 regions for global coverage)
const DEPLOY_REGIONS = [
  'us-east-1',       // N. Virginia (primary)
  'us-west-2',       // Oregon
  'eu-west-1',       // Ireland
  'eu-central-1',    // Frankfurt
  'ap-south-1',      // Mumbai
  'ap-northeast-1',  // Tokyo
  'ap-southeast-1',  // Singapore
  'sa-east-1',       // São Paulo
];
const PRIMARY_REGION = 'us-east-1';
const S3_BUCKET = 'genofx-function-code'; // Not used — code uploaded directly as ZipFile
const LAMBDA_ROLE_ARN = process.env.LAMBDA_EXECUTION_ROLE_ARN || `arn:aws:iam::${ACCOUNT_ID}:role/genofx-lambda-execution`;
const LAMBDA_TIMEOUT = 3;   // default: 3 seconds (config/functionDefaults.js)
const LAMBDA_MEMORY = 128;
const LAMBDA_RUNTIME = 'nodejs20.x';

/**
 * Get Lambda client for a region
 */
function getLambdaClient(region = PRIMARY_REGION) {
  return new LambdaClient({ region });
}

/**
 * Wrap user code in GenofX runtime handler.
 * Injects bindings SDK and routes HTTP request to user's handler.
 */
function wrapInRuntime(userCode, config = {}) {
  // The wrapper is deployed as CommonJS (.js, uses require/exports). User code often
  // uses ESM (`export default async function handler`), which is a SyntaxError when
  // loaded as CJS. Normalize it: bind the exported handler to __genofxUserHandler and
  // strip ESM export/import keywords so the code parses and the handler is reachable.
  // A BUILT function (unified build service) is one esbuild IIFE bundle with its npm dependencies inlined, exposed as
  // the global __genofxBundle. It must not go through the regex normalisation below (that strips import lines,
  // which is exactly why functions with dependencies could never work before).
  const normalizedUser = config.bundled
    ? `${String(userCode || '')}\nconst __bx = (typeof __genofxBundle !== 'undefined' && __genofxBundle) ? (__genofxBundle.default || __genofxBundle) : null;
const __bxo = __bx && typeof __bx === 'object' ? __bx : null;
const __genofxUserHandler = __bxo ? (typeof __bxo.fetch === 'function' ? __bxo.fetch.bind(__bxo) : null) : (__bx && typeof __bx === 'function' ? __bx : null);
if (__bxo && typeof __bxo.handler === 'function') exports.handler = __bxo.handler;   // a bundled CommonJS exports.handler (Lambda style)`
    : String(userCode || '')
    .replace(/export\s+default\s+async\s+function\s+(\w+)?/, 'const __genofxUserHandler = async function')
    .replace(/export\s+default\s+function\s+(\w+)?/, 'const __genofxUserHandler = function')
    .replace(/export\s+default\s+/, 'const __genofxUserHandler = ')
    .replace(/export\s+(const|let|var|function|class)/g, '$1')
    .replace(/^\s*import\s.+$/gm, '');

  return `
const https = require('https');
const http = require('http');

// GenofX Bindings SDK
const GENOFX_API = process.env.GENOFX_API_URL || 'https://api.genofx.com';
const USER_TOKEN = process.env.GENOFX_USER_TOKEN || '';
const USER_ID = process.env.GENOFX_USER_ID || '';

async function apiCall(path, options = {}) {
  const url = GENOFX_API + path;
  const res = await fetch(url, {
    ...options,
    headers: { 'Authorization': 'Bearer ' + USER_TOKEN, 'Content-Type': 'application/json', ...options.headers },
  });
  return res.json();
}

const bindings = {
  database: {
    get: (db, col, opts) => apiCall('/api/db/' + db + '/' + col + (opts?.q ? '?q=' + opts.q : '')),
    create: (db, col, doc) => apiCall('/api/db/' + db + '/' + col, { method: 'POST', body: JSON.stringify(doc) }),
    update: (db, col, id, doc) => apiCall('/api/db/' + db + '/' + col + '/' + id, { method: 'PUT', body: JSON.stringify(doc) }),
    delete: (db, col, id) => apiCall('/api/db/' + db + '/' + col + '/' + id, { method: 'DELETE' }),
  },
  storage: {
    // R2-backed object storage. Files are scoped to the user; path is a slash-separated key.
    get: (path) => apiCall('/api/drive/file?path=' + encodeURIComponent(path)),
    put: (path, data, type) => apiCall('/api/drive/upload', { method: 'POST', body: JSON.stringify({ path, data, contentType: type }) }),
    list: (prefix) => apiCall('/api/drive/list?path=' + encodeURIComponent(prefix || '/')),
    delete: (path) => apiCall('/api/drive/delete', { method: 'DELETE', body: JSON.stringify({ path }) }),
  },
  functions: {
    invoke: (id, payload) => apiCall('/api/functions/' + id + '/invoke', { method: 'POST', body: JSON.stringify({ payload }) }),
  },
  integrations: {
    execute: (app, action, params) => apiCall('/api/integrations/execute', { method: 'POST', body: JSON.stringify({ app, action, params }) }),
  },
  // KV service: bindings.kv.get(namespaceId, key) / put / delete / list (namespace ids from the KV page or a Worker's binding)
  kv: {
    get: async (ns, key, type) => { const r = await fetch(GENOFX_API + '/api/kv/namespaces/' + encodeURIComponent(ns) + '/values/' + encodeURIComponent(key), { headers: { Authorization: 'Bearer ' + USER_TOKEN } }); if (r.status === 404) return null; return type === 'json' ? r.json() : r.text(); },
    put: async (ns, key, value, opts = {}) => { const q = opts.expirationTtl ? '?expirationTtl=' + Number(opts.expirationTtl) : ''; const body = typeof value === 'string' ? value : JSON.stringify(value); return (await fetch(GENOFX_API + '/api/kv/namespaces/' + encodeURIComponent(ns) + '/values/' + encodeURIComponent(key) + q, { method: 'PUT', headers: { Authorization: 'Bearer ' + USER_TOKEN, 'Content-Type': typeof value === 'string' ? 'text/plain; charset=utf-8' : 'application/json' }, body })).ok; },
    delete: async (ns, key) => (await fetch(GENOFX_API + '/api/kv/namespaces/' + encodeURIComponent(ns) + '/values/' + encodeURIComponent(key), { method: 'DELETE', headers: { Authorization: 'Bearer ' + USER_TOKEN } })).ok,
    list: async (ns, opts = {}) => apiCall('/api/kv/namespaces/' + encodeURIComponent(ns) + '/keys' + (opts.prefix ? '?prefix=' + encodeURIComponent(opts.prefix) : '')),
  },
  env: process.env,
};

// User code (ESM exports normalized to __genofxUserHandler)
${normalizedUser}

// A plain Lambda handler written by the user (exports.handler = (event) => ...): keep it before the wrapper's own export replaces it.
const __userLambdaHandler = (typeof exports.handler === 'function') ? exports.handler : null;
// Lambda handler
exports.handler = async (event) => {
  try {
    if (__userLambdaHandler && !(event && (event.queueBatch || event.cron === true))) {
      const out = await __userLambdaHandler(event, {});
      if (out && typeof out === 'object' && out.statusCode !== undefined) return out;
      return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: typeof out === 'string' ? out : JSON.stringify(out == null ? {} : out) };
    }
    // Cron trigger (EventBridge rule from wrangler triggers.crons): route to the
    // worker's scheduled handler if the wrapped source defines one.
    if (event && event.queueBatch) {
      if (typeof __genofxQueueHandler === 'function') return await __genofxQueueHandler(event.queueBatch);
      return { statusCode: 500, body: '{"error":"no queue handler in this function"}' };
    }
    if (event && event.cron === true) {
      if (typeof __genofxScheduledHandler === 'function') return await __genofxScheduledHandler(event.scheduledTime);
      return { statusCode: 200, body: '{"error":"no scheduled handler in this function"}' };
    }
    // Parse API Gateway event
    const request = {
      method: event.httpMethod || event.requestContext?.http?.method || 'GET',
      url: event.rawPath || event.path || '/',
      headers: event.headers || {},
      body: event.body ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body) : null,
      query: event.queryStringParameters || {},
    };

    // Try to parse body as JSON
    try { if (request.body) request.json = JSON.parse(request.body); } catch { request.json = null; }

    let result;

    // Prefer the normalized user handler; fall back to older export shapes.
    if (typeof __genofxUserHandler === 'function') {
      result = await __genofxUserHandler(request, bindings);
    } else if (typeof module.exports.default === 'function') {
      result = await module.exports.default(request, bindings);
    } else if (typeof module.exports.fetch === 'function') {
      result = await module.exports.fetch(request, bindings);
    } else if (typeof module.exports.handler !== 'function') {
      // If user code is just a script, run it and capture console output
      result = { statusCode: 200, body: JSON.stringify({ message: 'Function executed', env: Object.keys(process.env).filter(k => k.startsWith('GENOFX_')) }) };
    }

    // Normalize response
    if (!result) result = { statusCode: 200, body: '{}' };
    if (typeof result === 'string') result = { statusCode: 200, body: result };
    if (typeof result === 'object' && !result.statusCode) {
      result = { statusCode: 200, body: JSON.stringify(result), headers: { 'Content-Type': 'application/json' } };
    }

    return {
      statusCode: result.statusCode || 200,
      headers: (function () { var h = { 'content-type': 'application/json', 'access-control-allow-origin': '*' }; var src = result.headers || {}; for (var k in src) { h[k.toLowerCase()] = src[k]; } return h; })(),
      body: typeof result.body === 'string' ? result.body : JSON.stringify(result.body || result),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: error.message, stack: process.env.NODE_ENV !== 'production' ? error.stack : undefined }),
    };
  }
};
`;
}

/**
 * Deploy a function to Lambda (primary region).
 *
 * @param {object} params
 * @param {string} params.functionId — UUID of the function
 * @param {string} params.userId — Owner user ID
 * @param {string} params.code — User's JavaScript code
 * @param {object} params.envVars — User-defined environment variables
 * @param {object} params.config — genofx.toml parsed config
 * @param {string} params.userToken — User's auth token for bindings
 * @returns {{ lambdaArn: string, url: string, region: string }}
 */
async function deployFunction({ functionId, userId, code, envVars = {}, config = {}, userToken = '' }) {
  const functionName = `genofx-fn-${functionId}`;

  // Wrap user code in runtime
  const wrappedCode = wrapInRuntime(code, config);

  // Create zip buffer
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('index.js', wrappedCode);
  const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

  // Environment variables
  const lambdaEnvVars = {
    GENOFX_API_URL: 'https://api.genofx.com',
    GENOFX_USER_TOKEN: userToken,
    GENOFX_USER_ID: userId,
    GENOFX_FUNCTION_ID: functionId,
    NODE_ENV: 'production',
    ...envVars,
    ...(await secretEnvFor(userId, functionId)),   // stored secrets: account < project < function (never in code)
  };
  if (config.bindings) {
    if (config.bindings.database) lambdaEnvVars.GENOFX_DB_BINDING = String(config.bindings.database);
    lambdaEnvVars.GENOFX_STORAGE_BINDING = 'true';  // storage is always available to every function
  }

  // AWS Lambda requires EVERY Environment.Variables value to be a String — a numeric
  // (or boolean/object) value triggers "NUMBER_VALUE can not be converted to a String".
  // User/agent-supplied envVars may contain numbers, so coerce all values to strings and
  // drop null/undefined entries.
  for (const k of Object.keys(lambdaEnvVars)) {
    const v = lambdaEnvVars[k];
    if (v === null || v === undefined) { delete lambdaEnvVars[k]; continue; }
    if (typeof v !== 'string') lambdaEnvVars[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }

  // Default 10s (was 3s): binding-heavy functions calling api.genofx.com cross-region
  // can exceed 3s on cold start. 10s is a safe ceiling; only affects max wait, not idle billing.
  const timeout = config.timeout || 10;
  const memory = config.memory || 256;
  const region = PRIMARY_REGION;
  const lambda = getLambdaClient(region);

  try {
    // Try update existing
    await lambda.send(new GetFunctionCommand({ FunctionName: functionName }));
    for (let ci = 0; ci < 8; ci++) {
        try { await lambda.send(new UpdateFunctionCodeCommand({ FunctionName: functionName, ZipFile: zipBuffer })); break; }
        catch (codeErr) {
          if (codeErr.name === 'ResourceConflictException' && ci < 7) { await new Promise(r => setTimeout(r, 5000)); continue; }
          throw codeErr;
        }
      }
    // Config update: a Lambda that just took a code update answers ResourceConflict
    // (update-in-progress) briefly — same retry treatment as the code update.
    for (let gi = 0; gi < 8; gi++) {
      try {
        await lambda.send(new UpdateFunctionConfigurationCommand({
          FunctionName: functionName, Timeout: timeout, MemorySize: memory,
          Environment: { Variables: lambdaEnvVars }, Runtime: LAMBDA_RUNTIME, Handler: 'index.handler',
        }));
        break;
      } catch (cfgErr) {
        if (cfgErr.name === 'ResourceConflictException' && gi < 7) { await new Promise(r => setTimeout(r, 5000)); continue; }
        throw cfgErr;
      }
    }
    log.info('[Lambda] Function updated', { functionName, region });
  } catch (e) {
    if (e.name === 'ResourceNotFoundException') {
      await lambda.send(new CreateFunctionCommand({
        FunctionName: functionName, Runtime: LAMBDA_RUNTIME, Role: LAMBDA_ROLE_ARN,
        Handler: config.handler || 'index.handler', Code: { ZipFile: zipBuffer },
        Timeout: timeout, MemorySize: memory,
        Environment: { Variables: lambdaEnvVars },
        Tags: { userId: String(userId), functionId: String(functionId), platform: 'genofx' },
      }));
      log.info('[Lambda] Function created', { functionName, region });
    } else {
      throw e;
    }
  }

  const lambdaArn = `arn:aws:lambda:${region}:${ACCOUNT_ID}:function:${functionName}`;
  const url = require('./publicHostname').functionUrl({ id: functionId, public_hostname: null });

  return { lambdaArn, url, region, functionName };
}

/**
 * Get nearest Lambda region from CF colo/country.
 */
function getNearestRegion(cfColo) {
  // Map CF colos to nearest Lambda region
  const regionMap = {
    // North America → us-east-1 or us-west-2
    'US': 'us-east-1', 'CA': 'us-east-1', 'MX': 'us-east-1',
    // Europe → eu-west-1 or eu-central-1
    'GB': 'eu-west-1', 'IE': 'eu-west-1', 'FR': 'eu-central-1', 'DE': 'eu-central-1',
    'ES': 'eu-west-1', 'IT': 'eu-central-1', 'NL': 'eu-central-1',
    // Asia → ap-south-1, ap-northeast-1, ap-southeast-1
    'IN': 'ap-south-1', 'PK': 'ap-south-1', 'BD': 'ap-south-1',
    'JP': 'ap-northeast-1', 'KR': 'ap-northeast-1',
    'SG': 'ap-southeast-1', 'TH': 'ap-southeast-1', 'MY': 'ap-southeast-1', 'AU': 'ap-southeast-1',
    // South America → sa-east-1
    'BR': 'sa-east-1', 'AR': 'sa-east-1', 'CL': 'sa-east-1',
  };
  return regionMap[cfColo] || PRIMARY_REGION;
}

/**
 * Invoke a function via Lambda (routes to nearest region).
 */
async function invokeFunction(functionId, payload = {}, region = PRIMARY_REGION) {
  const functionName = `genofx-fn-${functionId}`;
  const lambda = getLambdaClient(region);
  const start = Date.now();

  try {
    // payload from public-invoke already has the real request shape
    // (method, path, query, headers, body). Pass it directly as the Lambda event.
    // queue poller batches (queueBatch) and cron events are not HTTP: pass them through unchanged
    const event = payload.queueBatch ? { queueBatch: payload.queueBatch } : {
      httpMethod: payload.httpMethod || payload.method || 'GET',
      path: payload.path || '/',
      queryStringParameters: payload.queryStringParameters || payload.query || {},
      headers: payload.headers || {},
      body: payload.body || null,
      isBase64Encoded: payload.isBase64Encoded || false,
      rawPath: payload.path || '/',
    };

    let result;
    for (let ri = 0; ri < 4; ri++) {
      // a freshly-deployed Lambda can answer ResourceConflict ("update in progress",
      // state Pending) for a few seconds — retry briefly instead of 500-ing the user
      try {
        result = await lambda.send(new InvokeCommand({
          FunctionName: functionName,
          Payload: Buffer.from(JSON.stringify(event)),
          InvocationType: 'RequestResponse',
        }));
        break;
      } catch (invErr) {
        if (invErr.name === 'ResourceConflictException' && ri < 3) { await new Promise(r => setTimeout(r, 4000)); continue; }
        throw invErr;
      }
    }

    const responsePayload = JSON.parse(Buffer.from(result.Payload).toString());
    const duration = Date.now() - start;

    // Body may be plain text (the CF Response contract allows any Content-Type) —
    // parse JSON when it IS JSON, pass anything else through as a string.
    let body = responsePayload.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* plain text stays a string */ } }
    return {
      status: responsePayload.statusCode || 200,
      body: body != null ? body : responsePayload,
      headers: responsePayload.headers || undefined,
      duration_ms: duration,
    };
  } catch (e) {
    return { status: 500, body: { error: e.message }, duration_ms: Date.now() - start };
  }
}

/**
 * Delete a deployed function.
 */
async function deleteFunction(functionId, region = PRIMARY_REGION) {
  const functionName = `genofx-fn-${functionId}`;
  const lambda = getLambdaClient(region);

  try {
    await lambda.send(new DeleteFunctionCommand({ FunctionName: functionName }));
    log.info('[Lambda] Function deleted', { functionId });
  } catch (e) {
    if (e.name !== 'ResourceNotFoundException') {
      log.warn('[Lambda] Delete failed', { functionId, error: e.message });
    }
  }
}

/**
 * Deploy a function from a pre-built zip buffer (multi-file / repository deploy).
 *
 * Used by:
 *   - GitHub Actions deploy callback (user repo builds, zips output, POSTs to /deploy-callback)
 *   - Multi-file upload from dashboard
 *
 * The zip must contain an index.js (or index.mjs) at root with the handler export.
 * Can include node_modules, lib folders, etc. Max 50MB zip.
 *
 * @param {object} params
 * @param {string} params.functionId — UUID
 * @param {string} params.userId — Owner
 * @param {Buffer} params.zipBuffer — Complete zip file as Buffer
 * @param {object} params.envVars — User env vars
 * @param {object} params.config — genofx.toml config
 * @param {string} params.userToken — Auth token for bindings
 * @returns {{ lambdaArn: string, url: string }}
 */
async function sendWhenIdle(lambda, makeCommand, attempts = 12) {
  for (let i = 0; i < attempts; i++) {
    try { return await lambda.send(makeCommand()); }
    catch (e) {
      if (e.name !== 'ResourceConflictException' || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

async function deployFromZip({ functionId, userId, zipBuffer, envVars = {}, config = {}, userToken = '' }) {
  const functionName = `genofx-fn-${functionId}`;
  const region = PRIMARY_REGION;

  // Validate zip size (50MB max for direct upload)
  if (zipBuffer.length > 50 * 1024 * 1024) {
    throw new Error('Zip file exceeds 50MB limit. Reduce your bundle size.');
  }

  const lambdaEnvVars = {
    GENOFX_API_URL: 'https://api.genofx.com',
    GENOFX_USER_TOKEN: userToken,
    GENOFX_USER_ID: userId,
    GENOFX_FUNCTION_ID: functionId,
    NODE_ENV: 'production',
    ...envVars,
    ...(await secretEnvFor(userId, functionId)),   // stored secrets: account < project < function (never in code)
  };

  if (config.bindings) {
    if (config.bindings.database) lambdaEnvVars.GENOFX_DB_BINDING = 'true';
    lambdaEnvVars.GENOFX_STORAGE_BINDING = 'true';  // always enabled
  }

  // Lambda requires every Environment.Variables value to be a String.
  for (const k of Object.keys(lambdaEnvVars)) {
    const v = lambdaEnvVars[k];
    if (v === null || v === undefined) { delete lambdaEnvVars[k]; continue; }
    if (typeof v !== 'string') lambdaEnvVars[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }

  const lambda = getLambdaClient(region);
  const timeout = config.timeout ? Math.min(config.timeout, 30) : LAMBDA_TIMEOUT;
  const memory = config.memory ? Math.min(config.memory, 1024) : LAMBDA_MEMORY;

  try {
    await lambda.send(new GetFunctionCommand({ FunctionName: functionName }));

    // Exists — update. A Lambda still applying a previous update answers
    // ResourceConflict; retry the same call until it is idle.
    await sendWhenIdle(lambda, () => new UpdateFunctionCodeCommand({
      FunctionName: functionName,
      ZipFile: zipBuffer,
    }));

    // Wait for update to complete before updating config
    await new Promise(r => setTimeout(r, 1000));

    await sendWhenIdle(lambda, () => new UpdateFunctionConfigurationCommand({
      FunctionName: functionName,
      Timeout: timeout,
      MemorySize: memory,
      Environment: { Variables: lambdaEnvVars },
      Handler: config.handler || 'index.handler',
      Runtime: config.runtime || LAMBDA_RUNTIME,
    }));

    log.info('[Lambda] Function updated from zip', { functionId, size: zipBuffer.length, region });
  } catch (e) {
    if (e.name === 'ResourceNotFoundException') {
      await lambda.send(new CreateFunctionCommand({
        FunctionName: functionName,
        Runtime: config.runtime || LAMBDA_RUNTIME,
        Role: LAMBDA_ROLE_ARN,
        Handler: config.handler || 'index.handler',
        Code: { ZipFile: zipBuffer },
        Timeout: timeout,
        MemorySize: memory,
        Environment: { Variables: lambdaEnvVars },
        Tags: { userId: String(userId), functionId: String(functionId), platform: 'genofx', source: 'zip' },
      }));

      log.info('[Lambda] Function created from zip', { functionId, size: zipBuffer.length, region });
    } else {
      throw e;
    }
  }

  return {
    lambdaArn: `arn:aws:lambda:${region}:${ACCOUNT_ID}:function:${functionName}`,
    url: require('./publicHostname').functionUrl({ id: functionId, public_hostname: null }),
    region,
    functionName,
  };
}

module.exports = {
  applyFunctionEnv,
  deployFunction,
  deployFromZip,
  invokeFunction,
  deleteFunction,
  getNearestRegion,
  wrapInRuntime,
  DEPLOY_REGIONS,
  PRIMARY_REGION,
};
