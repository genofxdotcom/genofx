---
title: Deploy a site
description: How Pages builds a repository, finds the framework, and publishes the output folder.
---

## What GenofX does on every deploy

1. Clones the branch you chose.
2. Installs dependencies (`npm ci`, or `npm install` when there is no lockfile).
3. Runs the build command, when there is one.
4. Publishes the output folder. It must contain an `index.html` at its root.
5. Makes the new version live. The previous version stays live until then, and it stays in the Deployments tab for rollback.

## Framework detection

GenofX reads `package.json` and picks a default build and output folder:

| Found in dependencies | Build | Output |
|---|---|---|
| `next` | `npm run build` | `out` (static export) |
| `@sveltejs/kit` | `npm run build` | `build` |
| `svelte` | `npm run build` | `public` |
| `nuxt` | `npm run generate` | `.output/public` |
| `vue` | `npm run build` | `dist` |
| `react` with `vite` | `npm run build` | `dist` |
| `react` (other) | `npm run build` | `build` |
| `astro` | `npm run build` | `dist` |
| `vite` | `npm run build` | `dist` |
| `gatsby` | `npm run build` | `public` |
| no `package.json` | none | the repository root |

You can change any of them in the form, and the form's values win.

## Static sites and framework sites

- A **static** site answers an unknown path with 404.
- A **framework** site falls back to `index.html` for routes without a file extension (such as `/about`), so client-side routing works.
- A path with a file extension that does not exist (such as `/assets/app.js`) is always a 404. It is never answered with HTML.

## The output folder

Set it to the folder your build writes. A plain site with no build uses the repository root (`.`). If you publish the repository root, every file in it is public, except the files listed in [What is published](/docs/what-is-published). GenofX warns you when you create a site that way.

## Repository and branch checks

Creating a site checks that the repository exists, that your connected account can read it, and that the branch exists. If one of these fails, nothing is created and the reason is shown.
