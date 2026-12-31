---
title: Build time and limits
description: How long a build may run, how many builds an account may start, and how build minutes are counted.
---

## Time limits

- **Install** (`npm ci` or `npm install`): one budget of 20 minutes.
- **Build step** (the build command): 15 minutes. A build that reaches the limit stops, and its log says so.
- A build that never reports back is failed after 45 minutes, so no build stays open forever.

## How many builds you can start

An account can start 30 builds in 10 minutes. Past that, a deploy returns a message to wait a few minutes. Deploys that are already running are not affected.

## Build minutes

Each build counts its duration in whole minutes, rounded up, with a minimum of one minute per build. You get 100 build minutes free each month. Past that, each minute costs half a cent ($0.005), paid from credits. Settings, Usage shows the minutes used this month, the free minutes left, and what has been charged.

## Older builds

A build that started earlier cannot publish over a newer build that is already live. Its deployment shows as superseded.
