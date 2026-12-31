# Architecture

GenofX is one platform with four surfaces: an API, a dashboard, a public site, and an operations console. Each one is
a separate deploy target, so each has its own build and its own secrets.

```
          dashboard (web)        public site + docs       operations console
                 \                       |                        /
                  \                      |                       /
                   +-----------------  API  ---------------------+
                                        |
        +-------------+-------------+---+-------+--------------+
        |             |             |           |              |
   PostgreSQL     Hosting nodes   Functions   Pages router   Object storage
  (managed DB)   (Docker + proxy) (Lambda)    (Workers)      (R2 / S3)
```

## Parts

| Part | Stack | Notes |
|---|---|---|
| API | Node.js, Express, PostgreSQL | Auth, billing and metering, hosting engine, functions, pages, KV, databases. |
| Dashboard | React 18, Vite, Tailwind | Signed-in product UI. |
| Public site | React, Vite | Marketing pages, docs (from `docs/` content), legal pages. |
| Console | React, Vite | Operations for the owner and team. Behind an access gate. |
| Pages router | Cloudflare Worker | Serves published sites and routes `/api/*` to edge functions. |
| Database gateway | Cloudflare Worker with Durable Objects | SQLite-compatible databases. |
| Function dispatch | Cloudflare Worker | Public URLs for functions. |
| Hosting nodes | EC2 (ARM64), Docker, Traefik | Runs container apps in each region. Started on demand. |

## Data flow for a deploy

1. The user (or CLI, or MCP) asks the API to deploy a repository or image.
2. The API checks credits and limits, picks a node in the chosen region, and starts a build if needed.
3. The node runs the container behind the proxy, and the API points the app's DNS record at that node.
4. Usage is metered per hour and per request, and charged from the credit balance.

## Repositories

Two repositories. This one holds the product: the API, the dashboard, the site, the edge workers and the CLI.
Operations, infrastructure, deploy pipelines, the owner console and internal notes are in a private repository,
which consumes this one. See `docs/configuration.md` for the variable names the API reads.
