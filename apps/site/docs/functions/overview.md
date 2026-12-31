---
title: Functions
description: Serverless functions from a repository: JavaScript, TypeScript and Python, with a public URL and a free allowance.
---

A function is server code that runs when it is called. You create one from a repository or from inline code. GenofX builds it and gives it a URL.

## Languages

| Language | Entry file | Notes |
|---|---|---|
| JavaScript | `index.js`, `handler.js`, or the entry you set | Dependencies from `package.json` are bundled in at build. |
| TypeScript | `index.ts`, `handler.ts`, or the entry you set | Bundled like JavaScript. |
| Python | `main.py`, `app.py`, `handler.py` | Requirements from `requirements.txt`. See [Python functions](/docs/functions-python). |

A repository with a wrangler config (`wrangler.toml`, `wrangler.jsonc` or `wrangler.json`) is a Worker project: its `main` entry and its bindings are used. See [Bindings and cron](/docs/functions-bindings).

## Framework icons

GenofX detects a server framework from `package.json` (Hono, Express, Fastify, NestJS, Koa, Next.js, Vite) and shows its icon in the function list. Without one, the language's icon is shown, or `< >` when there is no known language.

## Limits

- Defaults, for JavaScript, TypeScript and Python functions alike: **3 seconds** per invocation and **128 MB** of memory.
- You can raise either one in the function's settings, up to **30 seconds** and **1 GB**. Larger values are capped.
- Worker projects (a wrangler config with bindings) use the same defaults and maximum. A `limits.cpu_ms` in the wrangler config sets the time, up to 30 seconds.
- Deploy package: 50 MB zipped (Python packages included).
- Each account gets 100 functions free. More cost a one-time credit payment per function.
- Requests: 100,000 a month free, then $0.60 per million requests from credits.
- GB-seconds (memory x run time, rounded up to 1 ms): 100,000 a month free, then $50 per million. A 128 MB function that runs for 3 seconds uses 0.375 GB-seconds per request.
- Builds count against the account's build minutes. See [Build time and limits](/docs/build-time-and-limits).

## Redeploys keep the live version

When a rebuild fails, the function keeps serving its last good version. The error is shown on the function, and the next successful build replaces it.
