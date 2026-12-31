---
title: KV
description: Key-value storage for Workers and functions. Read and write values by name, with optional expiry.
---

KV stores values under keys. Use it for things you read by name: sessions, API keys, settings, cached responses. For rows you query, use the database instead.

## Namespaces

A namespace is a separate key space. Create one on the KV page, or let a Worker create its own: each KV binding in a Worker's configuration gets a namespace named after the Worker and the binding. Redeploying keeps the same namespace and its data.

## In a Worker

Declare the binding in `wrangler.toml` (the `id` can be left empty; GenofX creates the namespace):

```toml
kv_namespaces = [
  { binding = "API_KEYS", id = "" }
]
```

Then use it like Workers KV:

```js
await env.API_KEYS.put('key-123', '1');                          // a string
await env.API_KEYS.put('settings', JSON.stringify({ a: 1 }));
await env.API_KEYS.put('token', 'abc', { expirationTtl: 3600 }); // expires in an hour (at least 60 seconds)
const value = await env.API_KEYS.get('key-123');                 // string, or null when missing or expired
const settings = await env.API_KEYS.get('settings', 'json');
await env.API_KEYS.delete('key-123');
const page = await env.API_KEYS.list({ prefix: 'token', limit: 100 });
```

## In a plain function

A function gets `bindings.kv`, with a namespace id (from the KV page):

```js
exports.handler = async (event, bindings) => {
  await bindings.kv.put('NAMESPACE_ID', 'greeting', 'hello');
  const hello = await bindings.kv.get('NAMESPACE_ID', 'greeting');
  return { statusCode: 200, body: hello };
};
```

## Limits

| | |
|---|---|
| Key | 512 bytes at most |
| Value | 25 MiB at most |
| Expiry | at least 60 seconds from now |
| Namespaces | 100 per account |

## Price

Reads and writes are charged as database row reads and writes, from your credit balance. See [pricing](/docs/builds/pricing-and-credits).

## Not yet

- Binary values (images, files) are not stored yet. Store text or JSON; use Storage for files.
- There is no metadata on values.
