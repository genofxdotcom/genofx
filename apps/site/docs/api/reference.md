---
title: API reference
description: The HTTP API for sites, functions, hosting and build usage, with the request and response shapes.
---

The API is at `https://api.genofx.com/api`. Every call except the public function endpoints needs your session token:

    Authorization: Bearer <token>

The CLI and the MCP server use the same API. A missing or expired token returns `401` with `code: AUTH_TOKEN_REQUIRED` or `TOKEN_EXPIRED`.

## Errors

Every error is JSON with an `error` text:

| Status | Meaning |
|---|---|
| 400 | The request is missing something or a value is out of range. |
| 401 | No valid token. |
| 403 | The account has reached a limit. The body has `code: ITEM_LIMIT_REACHED` and `limitInfo`. |
| 404 | Not found, or the id is not one of yours. |
| 409 | The name is taken (a subdomain, for example). |
| 422 | The repository or branch could not be found or read. |
| 429 | Too many requests. Builds: 30 starts per 10 minutes. |
| 500 | Something went wrong on our side. It is logged; try again. |

## Pages

| Method and path | What it does |
|---|---|
| `GET /pages/sites` | Your sites. |
| `POST /pages/sites` | Create a site. Body: `name`, `slug`, `gitUrl`, `branch`, `buildCommand`, `outputDir`, `framework`. Returns `site` and `warnings`. |
| `GET /pages/sites/check-slug?slug=` | Is the subdomain free. Returns `available` and `reason`. |
| `GET /pages/sites/:id` | One site. |
| `POST /pages/sites/:id/deploy` | Start a build. Returns a build id. |
| `GET /pages/sites/:id/deployments` | Deployments, newest first, with `status` and `build_phase`. |
| `DELETE /pages/sites/:id` | Delete a site. |

## Functions

| Method and path | What it does |
|---|---|
| `GET /functions` | Your functions. Each has `framework` and `language`. |
| `POST /functions` | Create from a repository (`gitUrl`, `branch`, `rootDir`) or inline code (`code`). |
| `GET /functions/check-name?name=` | Is the name free for you. |
| `GET /functions/:id` | One function, with `timeout_ms` and `memory_mb`. |
| `POST /functions/:id/build` | Start a build. |
| `POST /functions/:id/invoke` | Call the function with a JSON payload. |
| `DELETE /functions/:id` | Delete a function. |

A deployed function is also reachable at `https://function.genofx.com/<id>`.

## Usage

| Method and path | What it does |
|---|---|
| `GET /usage/builds` | Build minutes this month: `monthMinutesUsed`, `freeMinutes`, `billableMinutes`, `chargedCentsThisMonth`, and recent builds. |
| `GET /billing/status` | Your plan. |

## Hosting

| Method and path | What it does |
|---|---|
| `GET /hosting/apps` | Your hosted apps. |
| `GET /hosting/apps/:id` | One app, with its deployments. |

The endpoints above are the ones documented here. Other endpoints exist for the dashboard and may change; use the CLI or the MCP server for automation.
