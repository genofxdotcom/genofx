# Security policy

## Reporting a vulnerability

Do not open a public issue for a security problem. Email **security@genofx.com** with:

- what you found and where (file, route or page),
- steps to reproduce,
- the impact as you understand it.

We acknowledge reports within 3 working days and keep you updated until the fix ships. We credit reporters who want credit.

## Scope

In scope: the API, the dashboard, the public site, the CLI and the MCP server, as published from this repository.
Out of scope: denial-of-service tests, social engineering, and findings on third-party services we do not run.

## Secrets

Secrets are never committed. If you find a secret in the repository, report it the same way. We rotate and remove it.
