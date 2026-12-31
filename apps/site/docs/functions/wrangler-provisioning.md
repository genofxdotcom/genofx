---
title: Resources from your wrangler file
description: A wrangler.toml declares databases, KV namespaces, buckets and secrets. GenofX creates them at deploy, and applies D1 migrations.
---

GenofX reads your `wrangler.toml` (or `wrangler.jsonc`) when it builds a Worker, a function or a Pages site. It creates what the file declares, so you do not run `wrangler` yourself.

## What is created

| Declared | Created at deploy | Where you see it |
|---|---|---|
| `[[d1_databases]]` with `database_name` | a database with that name, and an id (a UUID, like Cloudflare) | Database page |
| `migrations_dir` with `*.sql` files | each migration runs once, in order, and is recorded | the database |
| `[[kv_namespaces]]` | a namespace per binding, titled `<name>:<binding>` | KV page |
| `[[r2_buckets]]` with `bucket_name` | a bucket folder | Storage page |
| `[[secrets_store_secrets]]` with `secret_name` | nothing: the secret value is never in the file | Secrets page, as pending until you set it |

Redeploys reuse the same resources. Data stays.

## Example

```toml
name = "notes-api"
main = "src/index.ts"
compatibility_date = "2025-01-01"

[[d1_databases]]
binding = "DB"
database_name = "notes"
migrations_dir = "migrations"

[[kv_namespaces]]
binding = "CACHE"
id = ""

[[r2_buckets]]
binding = "FILES"
bucket_name = "notes-files"

[[secrets_store_secrets]]
binding = "API_TOKEN"
secret_name = "NOTES_API_TOKEN"
store_id = "account"
```

Set the secret value on the Secrets page (or the function's environment settings). Until then `env.API_TOKEN.get()` returns `null`.

## Pages

A Pages site creates its databases, KV namespaces, buckets and secrets the same way. A static site cannot read bindings itself: link a function to the site (see [Edge functions](/docs/pages/edge-functions)) to read them.

## Check it

After a deploy, look at the Database, KV, Storage and Secrets pages. Each declared item should be there. If one is missing, the build log says why.
