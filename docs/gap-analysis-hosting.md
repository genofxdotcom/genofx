# Gap analysis: GenofX against a regular hosting platform

Status as of this commit. "Present" means the code path exists and ran in production. "Partial" means it exists
with a limit noted. "Missing" means no code yet. Competitor comparisons are not repeated here; this list is what a
developer expects from any static and framework host, checked against GenofX.

| Capability | Status | Notes |
| --- | --- | --- |
| Deploy a Git repository | Present | GitHub and GitLab. |
| Deploy on push | Present | Repository webhook registered with the user's token. Commit status on the commit. |
| Commit, message, author and "deployed by" per deployment | Present | Pages, Functions, Hosting. Manual deploys say "Manual deploy". |
| Monorepo: deploy one folder | Present | Pages root directory (wizard and settings). Detection reads that folder. |
| Functions folder becomes /api/* | Partial | `functions/` files route by path, with onRequest and per-method handlers. Middleware (`_middleware`) is not supported yet. |
| Preview deployment per branch or pull request | Partial | Each deployment has a preview address. Preview per pull request is not automatic. |
| Rollback to an earlier deployment | Present | Activate any earlier deployment. |
| Custom domains | Present | Pages custom domain field. DNS is the user's job. |
| Environment variables | Present | Per site, per app. Secrets are stored separately. |
| Build logs | Present | Live log for each build. |
| Build cache | Missing | Every build installs dependencies from scratch. |
| Per-branch environment variables | Missing | One set of variables per site. |
| Redirects and headers file (`_redirects`, `_headers`) | Partial | Pages router handles redirects and headers from the build config; the files themselves are not read yet. |
| Deploy hooks (HTTP URL that triggers a build) | Missing | Push deploys only. |
| Status badge | Missing | |
| Team roles beyond owner and shared access | Partial | Shared access per service. No role matrix. |
| Audit log of deployments and settings changes | Missing | Deployments are recorded; settings changes are not. |
| Analytics per site | Missing | |
| Uptime and health alerts for hosting apps | Partial | Health checks run; alert delivery to the user is limited. |
| Preview of a function locally (`genofx dev`) | Missing | |
| Cron schedules for functions | Present | |

## What was done in this round

- Deploy on push: the repository webhook is always registered (the App path was a dead end).
- Commit status text: "Deploying on GenofX…" while the build runs, then "Deployed on GenofX" or the failure.
- Deployments show the commit message, author and "deployed by" instead of file counts.
- Pages: a `functions/` folder is bundled by the build runner and deployed as a hidden function named `<slug>-edge`.
  It appears in the Functions list with that name.
- Pages: root directory field for monorepos.

## Known limits, in order of impact

1. Push deploys and the functions folder are not yet proven end to end on production (no session to register a hook).
2. `_middleware` in the functions folder is skipped.
3. Removing the `functions/` folder from a repository leaves the last edge function linked.
4. Build cache is missing; large monorepos rebuild everything on each push.
