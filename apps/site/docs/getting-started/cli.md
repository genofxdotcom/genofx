---
title: Command line
description: Install the genofx command and manage sites, functions and apps from a terminal.
---

## Install

    curl -sSL https://genofx.com/cli/install.sh | bash

## Sign in

    genofx auth login

## Common commands

    genofx pages list
    genofx pages create --name my-site --git-url https://github.com/you/my-site
    genofx pages create --name plain-site --git-url https://github.com/you/plain --build '' --output .
    genofx pages deploy <id>
    genofx functions list
    genofx functions create --name my-function --git-url https://github.com/you/my-function
    genofx functions invoke <id> --payload '{"x": 1}'
    genofx hosting list
    genofx update

`pages create` builds with `npm run build` and publishes `dist` unless you pass `--build` and `--output`. A plain static site (no build step) needs `--build ''` and `--output .`.

Run `genofx --help` or `genofx <command> --help` for every option.
