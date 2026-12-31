<p align="center">
  <img src="banner.png" alt="GenofX: host, run and ship software" width="100%">
</p>

<h1 align="center">GenofX</h1>

<p align="center">
  Deploy websites, apps, functions, databases and storage from one place.<br>
  A developer cloud with a dashboard, a CLI, and an MCP endpoint for AI agents.
</p>

<p align="center">
  <a href="#-features"><img alt="Status" src="https://img.shields.io/badge/status-beta-8B5CF6"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-all%20rights%20reserved-lightgrey"></a>
  <img alt="Node" src="https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/react-18-61DAFB?logo=react&logoColor=black">
  <img alt="Cloudflare" src="https://img.shields.io/badge/cloudflare-workers%20%2B%20pages-F38020?logo=cloudflare&logoColor=white">
  <img alt="AWS" src="https://img.shields.io/badge/aws-ses%20%7C%20lambda%20%7C%20ec2-232F3E?logo=amazonaws&logoColor=white">
</p>

---

## ✨ Features

| | Capability | What it does |
|---|---|---|
| 🌐 | **Pages** | Static sites and framework apps (Vite, Next, Nuxt, Astro, SvelteKit, Angular and more), with redirects, headers and edge functions on `/api/*`. |
| 🐳 | **Hosting** | Docker images and Git repositories, run as containers on regional nodes. Memory tiers, dedicated nodes, snapshots and region choice. |
| ⚡ | **Functions and Workers** | Node, Python and Worker-style code, with cron, KV, D1-compatible databases, R2-compatible storage and secrets bound from `wrangler.toml`. |
| 🗄️ | **Data** | Managed databases, key-value namespaces and file storage, with per-resource usage in the dashboard. |
| 🛒 | **Marketplace** | Ready-made open-source apps you can deploy in one click. |
| 💳 | **Pay as you go** | One price list. Credits never expire. Usage is metered per request, per GB-second, per GB of egress and per hosting hour. |
| 🔑 | **Secrets** | Environment secrets per resource, never written to published files. |
| 🤖 | **CLI and MCP** | `genofx` CLI for scripts and CI, and an MCP server so AI agents can deploy and inspect resources. |

## 🖼️ Screenshots

<p align="center">
  <img src="docs/screenshots/dashboard-analytics-dark.png" alt="Analytics overview, dark theme" width="49%">
  <img src="docs/screenshots/dashboard-marketplace-dark.png" alt="Marketplace, dark theme" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/dashboard-hosting-new-dark.png" alt="New deployment, choose a region and memory" width="49%">
  <img src="docs/screenshots/dashboard-home-light.png" alt="Home, light theme" width="49%">
</p>

## 🧭 How the code is laid out

| Path | What it is |
|---|---|
| `apps/api` | HTTP API (Node.js, Express, PostgreSQL). Hosting engine, functions, pages, KV, databases, billing, auth, and the MCP endpoint for AI agents. |
| `apps/dashboard` | The web dashboard (React 18, Vite, Tailwind, shadcn-style components). |
| `apps/site` | The marketing site, public docs, and legal pages (React, Vite). |
| `workers/` | Edge runtime: pages router, function dispatch, database gateway, hosting edge. |
| `packages/cli` | The `genofx` command-line tool. |
| `docs/` | Architecture, configuration names, screenshots. |

Operations, infrastructure and internal tools are kept in a separate private repository.

## 🚀 Quick start (local)

Requirements: Node.js 20 or newer, PostgreSQL 15 or newer, and a Cloudflare account for Workers and Pages features.

```bash
git clone https://github.com/genofxdotcom/genofx.git
cd genofx
cp apps/api/.env.example apps/api/.env        # fill in your own values
cd apps/api && npm install && npm run dev     # API on http://localhost:4000
cd ../dashboard && npm install && npm run dev # dashboard on http://localhost:5173
```

Every secret is read from the environment. Nothing is committed. See [`docs/configuration.md`](docs/configuration.md) for the full list of variable names and what each one does.

## 🔐 Security

- Secrets are never stored in the repository. The example file lists names only.
- Report vulnerabilities privately. See [`SECURITY.md`](SECURITY.md).
- Every admin route is behind an owner or team-role check.

## 🤝 Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first. Small fixes and documentation are welcome. For larger changes, open an issue so we can agree on the approach before you write code.

## 📄 License

All rights reserved. You may read the code and contribute through pull requests. You may not use, copy, modify or distribute it. See [`LICENSE`](LICENSE).
