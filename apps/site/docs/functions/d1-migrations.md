---
title: D1 migrations
description: Database migrations in a repository, applied at deploy, once each, in name order.
---

Put SQL files in a `migrations` folder at the root of the repository, named with a number first:

    migrations/0001_create_notes.sql
    migrations/0002_add_author.sql

## The rules

- Each file is applied once, in name order, before the new code goes live.
- The applied names are kept in the table `d1_migrations` of the database. A redeploy does not run them again.
- The database is the first `d1_databases` entry of the wrangler config.
- A new file is applied on the next deploy.
- If a file fails, the deploy stops with the SQL error. Files before it stay applied. The previous version keeps serving.
- A file that was never applied can be fixed in place. A file that was applied must not change, because its name is already recorded.

## The same on Pages

A Pages repository with a `migrations` folder and a D1 binding runs the same migrations. See [wrangler config on Pages](/docs/wrangler-on-pages).
