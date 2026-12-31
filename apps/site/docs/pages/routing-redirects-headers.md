---
title: Routing, redirects and headers
description: Redirect and rewrite rules with _redirects, custom headers with _headers, and clean URLs.
---

## Clean URLs

`/new` serves `new.html` when that file exists. A folder with an `index.html` serves at its path (`/docs/` serves `docs/index.html`).

## _redirects

Put a `_redirects` file in the output folder. One rule per line: `from to [status]`.

    /old-page      /new-page        301
    /blog/:slug    /posts.html?s=:slug  302
    /app/*         /app/index.html  200

- `301` and `302` send the visitor to the new address.
- `200` rewrites: the visitor stays on the address and gets the target's content. Use it for single-page apps.
- `:name` is a placeholder for one path segment. `*` matches the rest of the path, and `:splat` puts it in the target.

## _headers

Put a `_headers` file in the output folder. A path line, then indented headers:

    /*
      X-Frame-Options: DENY
      Referrer-Policy: strict-origin-when-cross-origin

    /assets/*
      Cache-Control: public, max-age=31536000

The rules apply to the path they are under. Later rules add to earlier ones.
