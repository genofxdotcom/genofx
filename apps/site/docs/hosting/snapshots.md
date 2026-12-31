---
title: Snapshots
description: Save a copy of a hosted app's files, and deploy it as a new app in any region. Snapshots are billed at the storage rate.
---

A snapshot is a saved copy of a hosted app's container: the files it has written and the image it runs on. Use snapshots to keep a point in time before a risky change, or to start a new app from a known state.

## Save a snapshot

Open the app, go to **Snapshots**, and choose **Save snapshot**. The copy is made in the background. It shows as *creating*, then *ready*. You can keep up to 10 snapshots per app.

## Deploy a snapshot

On a ready snapshot, choose **Deploy as new app**. Or open **Hosting → New → Snapshot**, pick the snapshot, a region and a memory size.

The image is loaded onto a server in the region you choose, then the app starts. Its environment variables come from the snapshot. A region with no server running starts one: the first deploy there takes about five minutes.

## Storage and price

- Snapshots are stored in our storage and billed at the **storage rate** ($0.08 per GB per month), in the same meter as your other storage. The first GB of storage is free, shared across your storage and snapshots.
- Deleting a snapshot stops its charge at once.

## What a snapshot does not include

- Volumes and data kept outside the container's filesystem are not in the snapshot.
- Compose stacks (apps that need a database container) cannot be snapshotted yet.
