---
title: Hosting apps
description: Run a Docker image, a repository with a Dockerfile, or a marketplace app on its own URL with HTTPS.
---

## Three ways to start

- **Docker image**: any public image. One container runs it.
- **Repository**: a repository with a Dockerfile. GenofX builds the image, then runs it.
- **Marketplace**: a ready app from the catalogue (65 apps, from Uptime Kuma to Grafana). Apps that need a database are deployed as a small stack with their database.

Each app gets a live URL at `<name>.genofx.app`, with HTTPS.

## Running

- **Logs**: the app's log and each deployment's log, with timestamps. A failed deployment keeps its log.
- **Sleep and wake**: sleep stops the container. Wake starts it again on the same URL.
- **Restart and redeploy** from the app page.

Hosting runs one instance per app. There is no automatic scaling.

## Crashes

An app that restarts repeatedly during its first minute of running is stopped, and the deployment shows "crash loop" with the container's last output.

## Prices

The free allowance is one hosted app. Each further app is unlocked once with a credit payment. A running app is billed per 256 MB of memory, by the hour, from credits. A sleeping app is not billed for its running time. Egress (traffic out) is billed per GB at $0.20.
