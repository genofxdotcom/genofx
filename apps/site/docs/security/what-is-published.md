---
title: What is published
description: Which files of a repository GenofX never publishes, even when the output folder is the repository root.
---

When a site is published, these files are never included, whatever the output folder:

- environment files: `.env`, `.env.*`, `.dev.vars`
- package and access configuration: `.npmrc`, `.netrc`
- keys and certificates: `*.pem`, `*.key`, `id_rsa*`, `id_ed25519*`
- repository folders: `.git`, `.github`, `node_modules`
- migration files and the wrangler config of a Pages project, which are applied at deploy and not published

Everything else in the output folder is public. A site whose output folder is the repository root publishes its source code, so GenofX warns you when you create such a site. Keep secrets in the account's secret store, or in the function's settings, and never in a file.
