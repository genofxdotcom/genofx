---
title: Next.js
description: Deploy a Next.js app. Static export goes to Pages; a server-rendered app goes to Hosting from a Dockerfile.
---

Which way to deploy depends on how the app renders.

## Static export (Pages)

Use this when the app is a static site: it has no API routes, no server components that fetch at request time, and no server-side rendering per request.

In `next.config.js`, turn on the static export:

```js
/** @type {import('next').NextConfig} */
const nextConfig = { output: 'export' };
module.exports = nextConfig;
```

Then deploy the repository on the Pages page. GenofX detects `next` in `package.json` and uses:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output folder | `out` |

The build writes `out/`, which has an `index.html`, and GenofX publishes it. Dynamic routes (`app/blog/[slug]`) must be generated at build time with `generateStaticParams`.

## Server-rendered app (Hosting)

Use this when the app does server rendering, API routes, or middleware. These need a running Node process, so the app runs as a container.

Add a `Dockerfile` at the root of the repository:

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "run", "start"]
```

Then create a hosted app from the repository on the Hosting page. The app listens on port 3000, which Next.js uses by default. If you change the port, set `PORT` in the app's environment settings to match.

Hosting builds the image from your Dockerfile, starts one container, and gives it a `https://<name>.genofx.app` address. Memory is billed per 256 MB by the hour; a sleeping app is not billed for running time.

## Things that trip people up

- **Images with `next/image`** need `unoptimized: true` under `images` in static export, because there is no image server in a static site.
- **Environment variables** that the browser reads must start with `NEXT_PUBLIC_` and are set before the build. Server-only variables are set in the app's environment settings and read at run time.
- **Build time**: the build runs with a 15 minute limit for the build step on Pages and Functions.
