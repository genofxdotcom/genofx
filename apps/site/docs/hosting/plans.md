---
title: Plans
description: Shared hosting is pay as you go. Dedicated plans give an app its own node. Prices for both are listed here.
---

## Shared

Shared hosting runs your app on a node with other apps. You pay for the memory your app uses, by the hour, from credits. A sleeping app is not charged. See [Memory and prices](/docs/hosting/memory-and-prices).

| Memory | Per hour | Per month | Status |
|---|---|---|---|
| 256 MB | $0.0055 | $4.00 | available |
| 512 MB | $0.0110 | $8.00 | available |
| 1 GB | $0.0219 | $16.00 | available |
| 2 GB | $0.0438 | $32.00 | available |

## Dedicated

A dedicated plan gives your app its own node. No other app shares its memory or CPU. Each plan is billed per month.

| Plan | Memory | Per hour | Per month | Status |
|---|---|---|---|---|
| Dedicated 2 GB | 2 GB | $0.0452 | $33 | available |
| Dedicated 4 GB | 4 GB | $0.0890 | $65 | available |
| Dedicated 8 GB | 8 GB | $0.1795 | $131 | available |
| Dedicated 16 GB | 16 GB | $0.3589 | $262 | available |

Create a dedicated app from the new-app page: choose **Dedicated** on the Docker tab, then a size. Dedicated apps run a Docker image (marketplace apps and public images). A server of that size starts in the region you choose, and the app deploys onto it, which takes about six minutes. Git builds on dedicated plans are not available yet.

The app pays the plan price by the hour while it exists. Removing the app frees its server.

## Shared or dedicated

| | Shared | Dedicated |
|---|---|---|
| Node | shared with other apps | one node for your app |
| Memory | pay per 256 MB block, per hour | a fixed node size per month |
| Limit on upgrade | the node's free memory | the node size you chose |
| Price | per hour, from credits | per month (billed by the hour from credits) |
