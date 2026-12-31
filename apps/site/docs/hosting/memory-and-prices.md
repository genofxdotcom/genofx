---
title: Memory and prices
description: How hosted app memory is billed (per hour, from credits), what a resize does, and what it costs.
---

A hosted app pays for its memory, by the hour, while it runs. A sleeping app is not charged.

## Price

| Memory | Per hour | Per month |
|---|---|---|
| 256 MB | $0.0055 | $4.00 |
| 512 MB | $0.0110 | $8.00 |
| 1 GB | $0.0219 | $16.00 |
| 2 GB | $0.0438 | $32.00 |

Memory is rounded up to whole 256 MB blocks. Charges come from your credit balance, every few minutes, and show in the usage history.

## Changing memory

Open the app's settings and choose a new memory size.

- **Upgrade:** the app restarts with the larger limit. The charge at the new size starts at the moment you change it.
- **Downgrade:** the app restarts with the smaller limit. The charge at the lower size starts at the moment you change it.

Time before the change is billed at the size it had.

## Node capacity

An app runs on a node with free memory. An upgrade needs that memory free on its node. If the node is full, the change is refused with a message. Larger memory on a full node is handled by moving the app to a node with room (planned; see [Plans](/docs/hosting/plans)).
