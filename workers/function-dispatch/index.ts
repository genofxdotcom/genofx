/**
 * GenofX Function Dispatch Worker
 *
 * Routes: function.genofx.com/{functionId}[/subpath]
 *
 * Proxies HTTP requests to the GenofX backend which invokes AWS Lambda.
 * Public endpoint — no auth needed (functions are public by design).
 *
 * Flow: Client → CF Worker → api.genofx.com/api/functions/public-invoke/{id} → Lambda
 */

import { errorPage, wantsHtml } from '../shared/errorPages';

interface Env {
  API_BASE: string; // https://api.genofx.com
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // Two dispatch modes:
    //   1. function.genofx.com/{functionId}[/subpath]     — classic UUID dispatch
    //   2. {slug}-{username}.genofx.tech[/{subpath}]        — public hostname dispatch:
    //      the whole DNS label ('{slug}-{username}') is the lookup key — the
    //      backend resolves rows by public_hostname (or UUID) in public-invoke.
    const host = url.hostname;
    const hostParts = host.split('.');
    const isTechHost = hostParts.length === 3 && hostParts[1] === 'genofx' && hostParts[2] === 'tech';
    let functionId: string;
    let subPathParts: string[];
    if (isTechHost) {
      functionId = hostParts[0];
      subPathParts = path.split('/').filter(Boolean);
    } else {
      const segments = path.split('/').filter(Boolean);
      functionId = segments[0];
      subPathParts = segments.slice(1);
    }

    if (!functionId || functionId === 'favicon.ico' || functionId === 'robots.txt') {
      return jsonResponse({
        service: 'GenofX Functions',
        usage: 'https://function.genofx.com/{function-id}',
        pretty: 'https://{function}-{username}.genofx.tech',
        docs: 'https://genofx.com/docs/functions',
      }, 200);
    }

    // The subpath is everything after the function ID (for hostname dispatch
    // the path itself is the subpath)
    // Keep a trailing slash: '/api/' and '/api' are different routes (Hono and Cloudflare Workers treat them so).
    const subPath = '/' + subPathParts.join('/') + (subPathParts.length && path.endsWith('/') ? '/' : '');

    try {
      const apiBase = env.API_BASE || 'https://api.genofx.com';

      // Read request body if present
      let body: string | null = null;
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        body = await request.text();
      }

      // Forward to backend public invoke endpoint
      const invokeUrl = `${apiBase}/api/functions/public-invoke/${functionId}`;
      const invokeResponse = await fetch(invokeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-Method': request.method,
          'X-Forwarded-Path': subPath + url.search,
          'X-Forwarded-Host': url.hostname,
          'X-Real-IP': request.headers.get('CF-Connecting-IP') || '',
        },
        body: JSON.stringify({
          method: request.method,
          path: subPath,
          query: Object.fromEntries(url.searchParams),
          headers: Object.fromEntries(request.headers),
          body: body,
        }),
      });

      // Parse Lambda response from backend (a non-JSON body here means the platform itself failed)
      const result = await invokeResponse.json().catch(() => null) as any;
      if (!result) return fail(request, 502, 'Function gateway returned an invalid response');

      if (!invokeResponse.ok) {
        return fail(request, invokeResponse.status, result.error || 'Function invocation failed');
      }

      // If backend returned a structured Lambda response, use it
      if (result.statusCode && result.body !== undefined) {
        const respHeaders = new Headers(result.headers || {});
        addCors(respHeaders);
        respHeaders.set('X-GenofX-Function', functionId);
        const bodyStr = typeof result.body === 'string' ? result.body : JSON.stringify(result.body);
        if (!respHeaders.has('Content-Type')) {
          respHeaders.set('Content-Type', 'application/json');
        }
        return new Response(bodyStr, {
          status: result.statusCode,
          headers: respHeaders,
        });
      }

      // Otherwise return the raw result
      const headers = new Headers({ 'Content-Type': 'application/json' });
      addCors(headers);
      headers.set('X-GenofX-Function', functionId);
      return new Response(JSON.stringify(result.result || result), {
        status: 200,
        headers,
      });
    } catch (e: any) {
      return fail(request, 502, 'Function execution error', e.message);
    }
  },
};

function corsHeaders(): Headers {
  const h = new Headers();
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID');
  h.set('Access-Control-Max-Age', '86400');
  return h;
}

function addCors(headers: Headers) {
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
}

function jsonResponse(data: any, status: number): Response {
  const headers = corsHeaders();
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(data), { status, headers });
}

/**
 * Platform-level failure (function missing, crashed, timed out, gateway down). Browsers get the
 * branded GenofX Functions error page; API/fetch callers keep a JSON error with the same status.
 * A function that deliberately returns its own 4xx/5xx is passed through untouched — that is the
 * function's response, not a platform error.
 */
function fail(request: Request, status: number, error: string, detail?: string): Response {
  const code = status >= 400 && status < 600 ? status : 500;
  if (wantsHtml(request)) {
    const r = errorPage('functions', code);
    addCors(r.headers);
    return r;
  }
  return jsonResponse(detail ? { error, detail } : { error }, code);
}
