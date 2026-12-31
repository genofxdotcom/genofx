---
title: Deploy on push
description: Deploy a Pages site, a function or a hosted app each time you push to its branch. GitHub and GitLab commit statuses show progress.
---

Turn on **Deploy on push** for a site, function or app with a connected repository. Each push to the branch you chose starts a build or deploy.

## What you see on the commit

| Status | Text | Meaning |
|---|---|---|
| pending | Checks running in GenofX… | the build or deploy is running |
| success | Deployed on GenofX | the new version is live |
| failure | Build failed: … | open the build log on GenofX |

The status is named `genofx/pages`, `genofx/functions` or `genofx/hosting`. It appears on the commit in GitHub and GitLab.

## GitHub

Deploy on push uses one GitHub App webhook for all repositories where the GenofX app is installed. You do not add a webhook per repository.

## GitLab

Enabling deploy on push creates a project webhook with a secret token. GitLab sends that token with each push, and GenofX checks it before it starts anything. If deploys stop, reconnect your GitLab account in Settings, then Git.

## Branches

Only pushes to the branch you selected start a deploy. Pushes to other branches and tag pushes are ignored.
