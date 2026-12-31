---
title: Edge functions
description: Serve API routes from a Pages site. Requests to /api/* on your site run one of your functions, with its bindings.
---

A Pages site is static. When it needs server code, link one of your functions to it. Every request to `/api/...` on the site's address then runs that function.

## Link a function

1. Create the function (for example from a repository with a `wrangler.toml`, or a single handler file).
2. Open the site, go to **Edge Functions**, and choose the function.

From then on:

| Request | Runs |
|---|---|
| `https://your-site.genofx.page/` | the static files |
| `https://your-site.genofx.page/api/hello?name=x` | your function, with the path `/api/hello` |

The function gets the request and answers with its own response. Its bindings work the same as in any function: D1 databases, KV namespaces, R2 buckets and secrets declared in its `wrangler.toml`.

## What the function sees

The path is passed through unchanged, so a function that handles `/notes` answers `/api/notes` when it is linked. Write your routes with the `/api` prefix in mind, or strip it in the handler.

## Limits

- A linked function uses the function limits: 3 seconds and 128 MB by default, up to 30 seconds and 1 GB.
- The site's static files are served from the edge. Only `/api/*` runs the function.
- Unlink by choosing no function on the site.
