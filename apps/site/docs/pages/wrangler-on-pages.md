---
title: wrangler config on Pages
description: How a Pages project reads wrangler.toml or wrangler.jsonc, and what runs at deploy.
---

A Pages repository can have a `wrangler.toml`, `wrangler.jsonc` or `wrangler.json` at its root. GenofX reads these keys:

| Key | What it does on Pages |
|---|---|
| `pages_build_output_dir` | The output folder, when the form leaves it blank. |
| `d1_databases` | The D1 database that the repository's migrations run against (the first one). |
| `migrations_dir` (inside a D1 entry) | Where the migration files are. Default `migrations`. |

## D1 migrations at deploy

Files named `migrations/NNNN_name.sql` are applied in name order, once each, before the new version goes live. The applied names are kept in `d1_migrations`. If a migration fails, the deploy stops with the SQL error, and the previous version keeps serving. See [D1 migrations](/docs/functions-d1-migrations) for the rules.

## What is not read

Pages sites do not run wrangler commands. Keys this page does not list are ignored, and nothing else in the config changes the site.
