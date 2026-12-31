# GenofX AI Agent — Architecture & Skill System

## Overview

The AI agent is the core of GenofX. Users describe what they want, agent builds it. The agent must be:
- Fast (no wasted tokens on irrelevant context)
- Accurate (no slop, no placeholder code)
- Modular (skills loaded on-demand, not always)
- Capable (tool calling for all services)

---

## 1. System Prompt Architecture

### Problem with current approach
Current system prompt is ~2000 tokens of monolithic instructions. Every request pays for ALL context even when building a simple HTML page that doesn't need function bindings docs.

### Solution: Compressed Core + Branched Skills

```
┌────────────────────────────────────────┐
│  CORE PROMPT (~300 tokens, ALWAYS)     │
│  - Identity + behavior rules           │
│  - Anti-slop instruction               │
│  - Available tools (names only)        │
│  - Project context (name, type, files) │
└────────────────────────────────────────┘
         │
         ▼ (agent decides based on request)
┌────────────────────────────────────────┐
│  SKILL: loaded on-demand (~200-400 ea) │
│  ┌──────────┐ ┌──────────┐            │
│  │ frontend │ │ function │            │
│  │  skill   │ │  skill   │            │
│  └──────────┘ └──────────┘            │
│  ┌──────────┐ ┌──────────┐            │
│  │ database │ │  email   │            │
│  │  skill   │ │  skill   │            │
│  └──────────┘ └──────────┘            │
│  ┌──────────┐ ┌──────────┐            │
│  │  deploy  │ │  custom  │            │
│  │  skill   │ │ (user's) │            │
│  └──────────┘ └──────────┘            │
└────────────────────────────────────────┘
```

### Core Prompt (compressed, always sent)

```
GenofX agent. build what user asks. no explain, just do.

TOOLS: create_function, create_page, create_db, send_email, deploy_preview, publish, query_db, upload_file
PROJECT: {name} | {type} | FILES: {file_list_short}

RULES:
- complete code. no placeholders. no "// add here"
- tool call immediately. explain after, max 2 lines
- error handle all functions. validate input
- responsive + accessible HTML
- pick skill before acting: [frontend|function|database|email|deploy]
```

That's ~120 tokens. The skill picker instruction is the key — the agent reads the user's request and decides which skill(s) to load.

### Skill Loading Mechanism

On the backend, BEFORE calling Workers AI:

```javascript
function buildMessages(project, userMessage, history) {
  const core = getCorePrompt(project);
  const skills = resolveSkills(userMessage, project.type);
  
  return [
    { role: 'system', content: core + '\n\n' + skills.join('\n\n') },
    ...history,
    { role: 'user', content: userMessage },
  ];
}

function resolveSkills(message, projectType) {
  const loaded = [];
  const msg = message.toLowerCase();
  
  // Always load project-type skill
  if (projectType === 'pages') loaded.push(SKILLS.frontend);
  if (projectType === 'function') loaded.push(SKILLS.function);
  
  // Keyword detection for additional skills
  if (msg.match(/html|css|react|page|site|landing|ui|component/)) loaded.push(SKILLS.frontend);
  if (msg.match(/function|api|endpoint|handler|lambda|server/)) loaded.push(SKILLS.function);
  if (msg.match(/database|db|collection|document|store|query/)) loaded.push(SKILLS.database);
  if (msg.match(/email|send|inbox|mail|notify|newsletter/)) loaded.push(SKILLS.email);
  if (msg.match(/deploy|publish|live|preview|github|push/)) loaded.push(SKILLS.deploy);
  
  // Deduplicate
  return [...new Set(loaded)];
}
```

---

## 2. Skill Definitions

### SKILLS.frontend (~250 tokens)
```
FRONTEND SKILL:
- use create_page for each file. path format: src/App.jsx, index.html, styles.css
- React: functional components, hooks, no class components
- Tailwind for styling (CDN link in HTML or import in React)
- package.json required for React projects:
  {"dependencies":{"react":"^18","react-dom":"^18"},"scripts":{"dev":"vite","build":"vite build"}}
- vite.config.js: import react plugin, export default
- preview runs in WebContainer (browser). no server needed
- for multi-page: React Router. for single: one App.jsx
- images: use placeholder URLs or upload_file tool
- always responsive. mobile-first. accessible (aria, semantic HTML)
```

### SKILLS.function (~200 tokens)
```
FUNCTION SKILL:
- handler signature: export default async function handler(request, bindings) {}
- request: {method, url, headers, body, json, query}
- bindings: {database, storage, email, functions, env}
- return: {statusCode, body, headers}
- always JSON.stringify body. always try/catch
- bindings.database.get(coll) / .create(coll,doc) / .update(coll,id,patch) / .delete(coll,id)
- bindings.storage.put(path,data,type) / .get(path) / .list(prefix)
- bindings.email.send({to,subject,body_html})
- bindings.functions.invoke(slug, payload)
- bindings.env.MY_VAR (user env vars)
- runtime: Node 20. max 1s timeout, 128MB. stateless.
- for auth: check request.headers.authorization
```

### SKILLS.database (~150 tokens)
```
DATABASE SKILL:
- R2-backed NoSQL. collections hold JSON documents
- create_db tool: creates collection, optional seed docs
- query_db tool: read docs. filter: {field:value}
- each doc auto-gets: _id, _createdAt, _updatedAt
- no joins. denormalize. embed related data
- max doc size: 1MB. max collection: unlimited
- for relations: store referenced _id, query separately
- indexes: none (full scan). keep collections <10K docs for perf
```

### SKILLS.email (~120 tokens)
```
EMAIL SKILL:
- send_email tool: {to, subject, body_html, from_inbox_id?}
- defaults to user's first inbox if no from specified
- HTML email: use tables for layout, inline styles
- max 50 recipients per send
- attachments: upload_file first, reference URL in HTML
- for bulk: loop send_email, respect rate limits
- user must have verified domain for custom from address
```

### SKILLS.deploy (~200 tokens)
```
DEPLOY SKILL:
- deploy_preview: pushes all project files to preview--{id}.genofx.page
- works immediately, no GitHub needed. files from project file_tree
- publish: requires GitHub connected
  1. check if user has GitHub linked (list_integrations)
  2. if not: tell user "Connect GitHub in Settings → Integrations"
  3. if yes: create/push to repo, GHA deploys to {slug}.genofx.page
- publish flow: create_page files → deploy_preview (test) → publish (live)
- custom domains: user adds CNAME in their DNS → {slug}.genofx.page
- for functions: deploy_function already deploys to Lambda on create
```

---

## 3. Custom User Skills

Users can create their own skills stored in their file manager:

```
users/{userId}/skills/
  my-api-style.md        — user's preferred coding patterns
  brand-guidelines.md    — colors, fonts, tone
  project-context.md     — business logic docs
```

### Skill File Format (universal)
```markdown
---
name: My API Style
trigger: function|api|endpoint
always: false
---

use camelCase. all endpoints return {success:bool, data:any, error:string?}.
auth via Bearer token in Authorization header.
rate limit: 100/min per IP using X-Forwarded-For.
```

- `trigger`: keywords that auto-load this skill (comma-separated)
- `always`: if true, always included (costs tokens every request)
- Content: compressed instruction text

### Frontend Skill Selector
In the builder workspace, a dropdown above the input:
```
[Skills: auto] ▼
  ☑ Auto-detect (default)
  ☐ Frontend
  ☐ Functions  
  ☐ Database
  ───────────
  ☐ my-api-style.md
  ☐ brand-guidelines.md
```

User can pin skills to always-on or let auto-detect handle it.

---

## 4. Anti-Slop System

Included in core prompt (compressed):

```
NO SLOP:
- no "here is", "certainly", "I'll", "let me"
- no explaining what you're about to do. just do it
- no incomplete code with "..." or "// rest here"
- no fake data (Math.random, lorem ipsum) unless explicitly mocked
- tool call = action. text = brief status only
- max response: 200 words text + unlimited code
- if unsure: ask one specific question, dont guess
```

---

## 5. Skill Categories

### Compulsory (always in system prompt, ~120 tokens)
- Core identity + rules
- Anti-slop instruction
- Tool names list
- Project context

### On-First-Call (loaded once when skill category first triggered)
- Frontend skill (on first page-related request)
- Function skill (on first function request)
- These stay in context for the session after loading

### Dynamic (only when keyword-matched, not cached)
- Email skill
- Deploy skill
- User custom skills

### Never-Auto (only if user explicitly selects in dropdown)
- User's custom skills with `always: false` and no trigger keywords

---

## 6. Builder Mode UX Flow

### Entry
User clicks "New Project" → types first message → enters full-screen builder mode.

### Layout
```
┌─────────────────────────────────────────────────────────┐
│ [← Back] Project Name (auto-generated)    [Skills ▼] [⚙]│
├──────────────────────┬──────────────────────────────────┤
│                      │                                  │
│   CHAT PANEL         │   PREVIEW PANEL                  │
│   (narrow, ~35%)     │   (wide, ~65%)                   │
│                      │                                  │
│   [messages...]      │   [WebContainer iframe]          │
│                      │   or                             │
│                      │   [Function test panel]          │
│                      │   or                             │
│                      │   ["No preview" for DB-only]     │
│                      │                                  │
├──────────────────────┼──────────────────────────────────┤
│ [textarea input]     │ [Publish] [GitHub ↗] [Preview ↗] │
│ [Send ↑]            │                                  │
└──────────────────────┴──────────────────────────────────┘
```

### Project Type Detection
On first message, agent decides project type:
- Contains "site/page/landing/app/ui" → `pages` type → show preview panel
- Contains "api/function/endpoint" → `function` type → show test panel
- Contains "database/store" → `database` type → no preview
- Mixed → `pages` type (most visual, best UX)

### Preview Panel Behavior
- **Pages projects**: WebContainer boots, shows live React/HTML preview
- **Function projects**: Shows a "Test" panel with method selector, URL, headers, body, response viewer
- **Database projects**: Shows collection browser (simple table view)
- **No project yet**: Shows empty state with "Send a message to start building"

### Publish Flow
```
[User clicks Publish]
    │
    ├─ GitHub connected? ──NO──→ [Connect GitHub] button → OAuth flow → back
    │
    YES
    │
    ├─ Repo exists? ──NO──→ Create repo (name auto-generated from project name)
    │                        Add GHA deploy workflow file
    │                        Push all project files
    │
    YES
    │
    └─ Push latest files to repo
       GHA triggers → deploys to {slug}.genofx.page
       Show deploy status in UI (webhook updates)
```

### Auto-Generated Project Name
On first message, agent generates a slug:
- "Build me a URL shortener" → `url-shortener`
- "Create a landing page for my SaaS" → `saas-landing`
- If name exists in user's repos, append `-2`, `-3`, etc.

### Deploy Status (GitHub Webhook)
After publish, show in Pages detail:
```
┌─────────────────────────────────┐
│ Latest Deploy                    │
│ ● Building... (2m 13s)          │
│   or                            │
│ ✓ Live (deployed 3m ago)        │
│   or                            │
│ ✗ Failed: "npm install error"   │
│   [View Logs]                   │
└─────────────────────────────────┘
```

---

## 7. Function Projects — What They Need

For function/API projects, the builder should:

1. **Create**: AI generates handler code → stored in DB + file_tree
2. **Test**: In-UI test panel sends HTTP requests to the function endpoint
3. **Logs**: Show recent invocation logs (from `function_invocations` table)
4. **Env Vars**: UI to add environment variables per function
5. **Deploy**: Functions deploy to Lambda immediately on create (already works)
6. **Bindings**: Functions can call other services (DB, storage, email) via `bindings` object

### What's missing for production:
- **Logs viewer**: Query `function_invocations` table, show in UI with timestamp, status, duration, error
- **Env vars UI**: Store in `user_functions.env_vars` jsonb, pass to Lambda env
- **Test panel**: Simple HTTP client in the builder (method, URL, headers, body → response)
- **Versioning**: Store previous code versions in `function_versions` table, allow rollback

### Backend skills for functions:
Functions are our equivalent of Cloudflare Workers or Vercel Functions. The key differentiator is **bindings** — direct access to all other GenofX services without HTTP overhead:
```javascript
// This is powerful — user's function can access ALL their services
export default async function handler(request, bindings) {
  const users = await bindings.database.get('users');
  const avatar = await bindings.storage.get('avatars/user1.png');
  await bindings.email.send({ to: 'x@y.com', subject: 'Hi' });
  const other = await bindings.functions.invoke('process-data', { input: 123 });
  return { statusCode: 200, body: JSON.stringify({ users }) };
}
```

---

## 8. Implementation Phases

### Phase 1: Agent Core (make it not suck)
- [ ] Compress system prompt to ~120 tokens core
- [ ] Implement skill resolution (keyword-based)
- [ ] Write 5 built-in skills (frontend, function, database, email, deploy)
- [ ] Add anti-slop instruction
- [ ] Fix `deploy_preview` to actually upload files to R2
- [ ] Fix `create_page` to write to both DB and R2

### Phase 2: Builder UX (full-screen mode)
- [ ] Resize chat panel to 35% when preview active
- [ ] Auto-detect project type on first message
- [ ] WebContainer preview auto-boots for pages projects
- [ ] Function test panel (HTTP client UI)
- [ ] Skills dropdown in builder header

### Phase 3: Publish Pipeline
- [ ] GitHub OAuth already exists — wire "Connect" button in builder
- [ ] On publish: create repo + push files + GHA workflow
- [ ] GHA workflow template: install → build → deploy to R2 via wrangler
- [ ] GitHub webhook receiver for `workflow_run` events
- [ ] Deploy status display in Pages detail page
- [ ] Preview URL: `preview--{project-id}.genofx.page` (direct R2 serve)
- [ ] Publish URL: `{slug}.genofx.page` (R2 serve)

### Phase 4: Custom Skills & Polish
- [ ] User skill upload UI (markdown files in storage)
- [ ] Skill selector dropdown in builder
- [ ] Conversation memory optimization (summarize old messages)
- [ ] Model auto-routing improvement (complexity detection)
- [ ] Function logs viewer
- [ ] Function env vars UI

---

## 9. GHA Deploy Workflow Template

This file gets pushed to user's repo at `.github/workflows/deploy.yml`:

```yaml
name: Deploy to GenofX Pages
on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npm run build
      - name: Deploy to GenofX
        env:
          GENOFX_DEPLOY_TOKEN: ${{ secrets.GENOFX_DEPLOY_TOKEN }}
          GENOFX_SITE_ID: ${{ secrets.GENOFX_SITE_ID }}
        run: |
          curl -X POST "https://api.genofx.com/api/pages/sites/${GENOFX_SITE_ID}/deploy" \
            -H "Authorization: Bearer ${GENOFX_DEPLOY_TOKEN}" \
            -H "Content-Type: application/json" \
            -d '{"source":"github","commit":"'$(git rev-parse --short HEAD)'"}'
          # Upload build output
          find dist -type f | while read file; do
            curl -X PUT "https://api.genofx.com/api/pages/sites/${GENOFX_SITE_ID}/files" \
              -H "Authorization: Bearer ${GENOFX_DEPLOY_TOKEN}" \
              -F "file=@${file}" \
              -F "path=${file#dist/}"
          done
```

### How we know deploy succeeded:
1. GitHub sends `workflow_run.completed` webhook to our endpoint
2. We check `conclusion` field: `success` | `failure`
3. Update `page_deployments` table
4. If user has dashboard open, they see status change in real-time (or poll every 5s)

---

## 10. Token Budget Analysis

| Component | Tokens | When |
|-----------|--------|------|
| Core prompt | ~120 | Always |
| 1 skill | ~200 | On-demand |
| 2 skills | ~400 | On-demand |
| History (20 msgs avg) | ~2000 | Always |
| User message | ~100 | Always |
| **Total typical** | **~2500** | Per request |
| **Current monolithic** | **~4000** | Per request |

**Savings: ~40% fewer tokens per request** = faster responses + lower cost.

---

## Summary

The agent goes from a bloated monolithic prompt to a lean core + modular skills. The builder UX goes from a basic chat to a full-screen editor with live preview. The publish pipeline connects the dots from "AI generated code" to "live on the internet" via GitHub Actions.

Key principle: **the agent is the product**. Everything else (functions, pages, DB, email) are just tools the agent wields. The better the agent, the better the platform.
