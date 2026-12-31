---
title: Quick start
description: Deploy a static site from a repository in a few minutes.
---

## 1. Sign in

Sign in at dash.genofx.com. Connect GitHub or GitLab under Settings, Connections, so GenofX can read your repositories. Private repositories need the account that owns them.

## 2. Create a site

Open **Pages**, choose **New site**, then:

1. **Repository**: pick the repository and branch from your connected account.
2. **Details**: name, subdomain (`yourname.genofx.page`), framework and build settings. GenofX reads the framework from the repository's `package.json`.
3. **Deploy**: GenofX checks the subdomain, creates the site and builds it. The progress bar shows each step: Initializing, Building, Deploying.

When the build finishes, the site is live at its subdomain over HTTPS.

## 3. Change it and deploy again

Push a change, then press **Deploy** on the site (or run `genofx pages deploy <id>`). Each deploy keeps the previous version live until the new one is ready. Old deployments stay in the Deployments tab.

## If something fails

The deploy shows the reason. The most common ones are in [Deploy errors](/docs/deploy-errors).
