---
title: Workers projects on functions
description: Run Cloudflare Workers-style code (a default export with fetch, Hono apps, addEventListener) on GenofX functions.
---

You can deploy a Worker project to GenofX functions from a Git repository. Two styles work without changes:

- **Module style:** `export default { async fetch(request, env, ctx) { ... } }`, or a Hono app exported as default.
- **Service-worker style:** `addEventListener('fetch', (event) => event.respondWith(...))`, as used by Hono's `app.fire()`.

## Runtime features

- `Request`, `Response`, `Headers`, `URL`, `URLSearchParams`, `TextEncoder` and `ReadableStream` as in Workers.
- `caches` (the Cache API). It always misses, so cached responses are not stored. Code that uses it keeps working.
- `HTMLRewriter` for reading a page's head: `.on(selector, { element, text })` and `.transform(response)`. Selectors: a tag, or a tag with an attribute (`meta[property="og:title"]`).
- Bindings from your `wrangler.toml`: D1, KV, R2 and secrets (see [Resources from your wrangler file](/docs/functions/wrangler-provisioning)).

## Not supported

- Durable Objects (a deploy stops with a clear message).
- Cloudflare-only APIs beyond the list above.
- Projects that need a licence-restricted or private runtime.

## Tested projects

These public projects run on GenofX functions as they are: a Hono template, a URL shortener with KV, and two QR-code generators. Each answers its routes after a deploy.
