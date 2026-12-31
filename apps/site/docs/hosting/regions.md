---
title: Regions
description: Choose where a hosted app runs. Automatic places it in any region with capacity. A chosen region keeps it there.
---

When you create a hosted app, you can choose a region. **Automatic** (the default) uses any region with room. A chosen region places the app only in that region.

A region with no server running starts one when you ask for it. Your first app there gets a message that the server is starting: try again in about 5 minutes. Nothing is moved to another region without your choice. Each app in a region gets its own address, and its server has a fixed IP address.

## Regions

| Region | Location | Status |
|---|---|---|
| ap-south-1 | Mumbai, India | ready |
| us-east-1 | N. Virginia, United States | starts on first use (about 5 minutes) |
| us-west-2 | Oregon, United States | starts on first use (about 5 minutes) |
| eu-west-1 | Dublin, Ireland | starts on first use (about 5 minutes) |
| eu-west-2 | London, United Kingdom | starts on first use (about 5 minutes) |
| eu-central-1 | Frankfurt, Germany | starts on first use (about 5 minutes) |
| ap-southeast-1 | Singapore | starts on first use (about 5 minutes) |
| ap-northeast-1 | Tokyo, Japan | starts on first use (about 5 minutes) |
| sa-east-1 | São Paulo, Brazil | starts on first use (about 5 minutes) |

A server runs only while apps use it. When a region has no apps left, its server is removed after a short wait, and its IP address is released.

## Changing region

An app keeps its region. To move an app to another region, create a new app there and remove the old one.
