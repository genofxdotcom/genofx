---
title: Bindings and cron
description: The bindings GenofX provides to a Worker project, and cron triggers.
---

A Worker project declares its bindings in its wrangler config. GenofX provisions them and passes them to the function as `env`.

| Binding in the config | In code | What it is |
|---|---|---|
| `d1_databases` | `env.DB.prepare(sql).bind(...).all()` | A D1 (SQLite) database |
| `kv_namespaces` | `env.CACHE.get(key)` and `env.CACHE.put(key, value)` | Key-value storage |
| `r2_buckets` | `env.FILES.put(key, body)` and `env.FILES.get(key)` | Object storage |
| `queues.producers` | `env.JOBS.send(message)` | Send messages to a queue |
| `vars` | `env.NAME` | Plain configuration values |
| `triggers.crons` | an exported `scheduled(event, env)` handler | Scheduled runs |
| `assets` | served from its directory | Static text files (HTML, CSS, JavaScript) |

## Cron

Each cron expression in `triggers.crons` runs the exported `scheduled` handler. The schedule is set in the config, and the cron runs use the function's bindings.

## Not supported yet

- Durable Objects.
- Binary static assets (images, fonts). Text assets only.
