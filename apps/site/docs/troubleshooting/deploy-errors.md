---
title: Deploy errors
description: What the common deploy and create errors mean, and what to do.
---

| Message | Meaning | What to do |
|---|---|---|
| The repository ... was not found, or your GitHub account cannot read it | The repository does not exist, or the connected account has no access. | Check the URL. For a private repository, connect the account that owns it under Settings, Connections. |
| The branch ... does not exist | The branch is not in the repository. | Choose an existing branch. |
| The subdomain is taken | Another site uses this name. | Choose another subdomain. |
| Pages limit reached | Your free sites are used. | Delete a site, or unlock one more with credits. |
| Too many builds started in a few minutes | You started 30 builds in 10 minutes. | Wait a few minutes. |
| Install failed or timed out | Dependencies did not install within 20 minutes. | Check the lockfile and the install command. |
| The build step reached its time limit | The build ran longer than 15 minutes. | Make the build faster, or split it. |
| migration NNNN failed: ... | A migration file raised an SQL error. | Fix that file. Files before it stay applied. See [D1 migrations](/docs/functions-d1-migrations). |
| index.html loads source files | The output is not a built page. | See [A site is blank](/docs/blank-page). |
| Output folder has no index.html | The output folder is wrong. | Set the output folder to the folder your build writes. |
| A newer deployment went live first | An older build finished after a newer one. | Nothing: the newer version is live. |
