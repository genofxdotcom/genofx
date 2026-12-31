# GenofX AI Builder — Agent Environment Map

This maps everything the AI builder agent sees and can touch, so the environment can be
replicated and tested. Source of truth: `backend/routes/aiRoutes.js` (`_internals` export).

## Request payload (POST /api/ai/chat)
```
{ project_id, message, model?, attachments?: { repos[], secrets[], skills[] } }
```
- `attachments.repos` → validated against github/gitlab host + capped at 10.
- `attachments.secrets` → key names; validated against the user's OWN stored secret keys.
- `attachments.skills` → curated skill ids; validated against services/skillCatalog.js.
- Auth: `requireAuth` (JWT). Rate limited per plan (`checkAIRateLimit`).

## Model resolution
- `getModelForTask(task)` reads `ai_task_models` (5-min cache) with a fallback map.
- `loopTask = project.type === 'deploy' ? 'deploy' : 'code_generate'`.
- Workers AI called via worker binding: `https://genofx-healthcheck.genofx.workers.dev/ai/run`
  (header `X-AE-Secret`). BYOK removed — always GenofX Workers AI models.
- All model slugs verified live on CF account `5b49642f…` (ai/models/search).

## Context assembled into `messages`
1. `system` → `buildSystemPrompt(project, message, repos, skillIds, secretKeys)`
   = CORE_PROMPT + ATTACHED REPOSITORIES + ATTACHED SKILLS + ATTACHED SECRETS (keys only).
2. prior conversation `history` (last 20 msgs; `tool` role mapped to `assistant`).
3. skill context (capability patterns) → injected ONCE on the first turn only.

## Agentic handles (17 tools → resources touched)
| Tool | Resource / service | Notes |
|---|---|---|
| `create_function` | `user_functions` + Lambda deploy | syntax-checked before deploy |
| `verify_function` | — | JS syntax check only, no writes |
| `create_database_collection` | R2 via `databaseRoutes.createDocument` | seeds empty collection |
| `create_job` | `user_jobs` | optional cron |
| `create_page` | `ai_projects.file_tree` (flat map) | one file per call |
| `deploy_preview` | R2 via `pagesService` | `preview--{id}.genofx.page` |
| `publish_site` | `user_sites` + R2 | `{slug}.genofx.page` |
| `read_project` | `ai_projects.file_tree/resources` | read-only |
| `send_email` | `emailSendService.send` | send-only (SES) |
| `create_email_sender` | `emailSendService.createSender` | verified sender |
| `set_secret` | `secretsService.setSecret` | encrypted; env on next deploy |
| `host_repo` | `deployToHosting` (github/gitlab) | public repo |
| `host_private_repo` | `deployToHosting` (private) | deploy key / token |
| `host_docker` | `deployToHosting` (docker) + `marketplace_apps` | image or marketplace |
| `host_project` | guidance only | directs to git push / publish_site |
| `hosting_status` | `hosting_apps` | lists user apps |
| `hosting_manage` | `hostingService` + `hostingScheduler` | redeploy/sleep/wake/logs/set_env/delete |

## Error classifiers (loop feedback)
- `checkJsSyntax(code)` → pre-deploy syntax gate.
- `isInfraError(e)` / `isCodeError(e)` → decide whether to retry vs surface to user.

## Loop
- `MAX_STEPS` = 12 (free) / 24 (paid); wall-clock deadline 90s/180s. Always terminates.
- Each step: model → tool_calls → `executeTool` → real result fed back → repeat.
