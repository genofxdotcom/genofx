# GenofX Infrastructure Migration Plan
## CMS → Worker + Analytics Engine + D1

---

## 1. Current Data Insights in CMS (All Categories)

### Dashboard Stats (adminRoutes /dashboard/stats)
- Total users, enterprise users
- Total functions, total sites, total AI projects
- Signups 7d chart, Invocations 7d chart

### Analytics: Compute (/analytics/compute)
- Total invocations, avg latency, error rate
- Invocations timeline chart
- Top functions by invocations

### Analytics: Errors (/analytics/errors)  
- Total errors, unique errors, affected users
- Error timeline chart
- Error table with stack traces

### Analytics: Revenue (/analytics/revenue)
- Total revenue, MRR, new customers
- Revenue timeline chart
- Top depositors

### Analytics: Finance (/finance/overview)
- Polar revenue (gross, net, fees)
- AWS cost breakdown by service
- Cloudflare cost
- Net profit, margin
- Monthly P&L

### DevOps (/devops/*)
- Service health checks (API, RDS, R2, CF Pages, Lambda, Pages Router)
- ECS/Lambda metrics (total users, functions, sites, invocations 24h)
- Lambda regions status

### Newsletter
- Campaigns (sent, open rate, click rate, bounces)
- Subscribers (total, active, unsubscribed, enterprise)
- Templates

### Collections
- Credit transactions (topups, usage, coupons)
- Credit coupons (active, expired, redeemed)
- Function invocations (total, success, errors, avg duration)
- Service usage (compute, storage, AI)
- Feature flags
- AI models

---

## 2. Automations Currently in Backend (to move to Worker)

| Automation | Current Location | Schedule | Purpose |
|-----------|-----------------|----------|---------|
| Usage tracking flush | server.js + usageTrackingService | Every 1h | Flush meter data to Polar |
| Model auto-update | modelAutoUpdateService | Periodic | Update AI model registry |
| Session cleanup | sessionCleanupService | Every 5m | Stop idle sessions (legacy, can remove) |
| Workflow cron | workflowEngine | Every 1m | Run due cron workflows (discontinued, can remove) |
| Daily summary | dailySummaryScheduler | 23:00 UTC | AI-generated summary email |
| Monthly billing | monthlyBillingWorker | Monthly | Legacy Cloud OS billing (can remove) |
| Storage billing | storageBillingService | 1st of month | Deduct storage costs from credits |
| Sitemap generation | scripts/generate-sitemaps.js | 4 AM UTC | Write sitemaps to R2 |
| Health check | CMS worker | Every 1m | Check service health + alert |
| Docs auto-update | CMS worker | 2 AM UTC | Analyze commits → update docs |

### What to KEEP in backend (needs RDS access):
- Storage billing (queries users table for balance)
- Usage tracking flush to Polar (queries service_usage)

### What to MOVE to CF Worker:
- Health check ✅ (already in CMS worker)
- Docs auto-update ✅ (already in CMS worker)
- Daily summary email (move to worker — only needs AI + email send)
- Sitemap generation (move to worker — only writes to R2)

### What to REMOVE (discontinued):
- Session cleanup (Cloud OS discontinued)
- Workflow cron (DataFlow discontinued)
- Monthly billing worker (old subscription model)
- Model auto-update (static registry is fine)

---

## 3. Analytics Engine Plan

CF Analytics Engine: write unlimited events, query with SQL, 90-day retention, $0.

### Datasets to create:

```
genofx-requests      — every API request (path, method, status, latency, userId)
genofx-invocations   — every function invocation (functionId, status, duration, error)
genofx-ai-usage      — every AI request (model, tokens, projectId, userId)
genofx-deploys       — every deploy event (siteId, source, status, duration)
genofx-errors        — every error (service, message, stack, userId, path)
genofx-billing       — every credit event (type, amount, userId, balance_after)
```

### How to write:
From the backend (Lightsail), call CF Analytics Engine API:
```javascript
// In any route handler after the action completes:
await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/analytics_engine/sql`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${CF_TOKEN}` },
  body: `INSERT INTO genofx_requests (blob1, blob2, double1, double2) VALUES ('${path}', '${userId}', ${statusCode}, ${latencyMs})`
});
```

Or better: use the Workers Analytics Engine binding from a CF Worker that proxies writes.

### How to query (CMS reads):
CMS worker or admin endpoint queries Analytics Engine via SQL API:
```sql
SELECT blob1 as path, COUNT(*) as hits, AVG(double2) as avg_latency
FROM genofx_requests
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY blob1
ORDER BY hits DESC
LIMIT 20
```

### Error Tracking Design:
**Simple logs explorer, not full Sentry.** Write structured error events to `genofx-errors` dataset:
- blob1: service (api, worker, function, pages)
- blob2: error message (truncated to 256 chars)
- blob3: userId
- blob4: request path
- blob5: stack trace (first 500 chars)
- double1: HTTP status code
- double2: timestamp epoch

Query for the CMS errors page:
```sql
SELECT blob2 as message, blob1 as service, COUNT(*) as occurrences
FROM genofx_errors
WHERE timestamp > NOW() - INTERVAL '24' HOUR
GROUP BY blob2, blob1
ORDER BY occurrences DESC
LIMIT 50
```

---

## 4. D1 Migration — What Moves from RDS

### Tables that should move to D1 (read-heavy, no joins needed, content-like):

| Table | Reason | Current Size |
|-------|--------|-------------|
| cms_docs | Content, read-heavy, rarely written | Small |
| cms_doc_categories | Content metadata | Tiny |
| blog_posts | Content served to Lumina | Small |
| changelog_entries | Content served to Lumina | Small |
| ai_models | Static registry, read-heavy | Tiny |
| feature_flags | Config, read globally | Tiny |
| newsletter_subscribers | Read by worker for sends | Medium |
| newsletter_campaigns | Read by worker | Small |
| newsletter_templates | Read by worker | Small |

### Tables that STAY in RDS (transactional, join-heavy, core business):

| Table | Reason |
|-------|--------|
| users | Auth, balance, core identity — everything joins to this |
| user_functions | Transactional CRUD, Lambda deploy state |
| user_sites | Transactional CRUD, deploy state |
| ai_projects | Active sessions, file_tree (large jsonb) |
| ai_messages | Conversation history (large, append-heavy) |
| credit_transactions | Financial ledger, must be consistent |
| credit_coupons | Redemption with atomicity needed |
| function_invocations | High-write (every invocation) |
| service_usage | High-write (meters) |
| email_inboxes / messages | Transactional |
| auth_sessions | Auth state |
| github_connections | OAuth tokens |

### How Lumina retrieves content currently:
- `GET /api/content/docs/:slug` → backend queries `cms_docs` 
- `GET /api/blog` → backend queries `blog_posts`
- `GET /api/changelog` → backend queries `changelog_entries`

### After D1 migration:
These endpoints would be served by a CF Worker with D1 binding — much faster (edge, no round-trip to Lightsail→RDS). The backend would still have fallback routes that proxy to the worker.

---

## 5. Pingflare Setup Guide

### Deploy:
```bash
git clone https://github.com/isala404/pingflare.git
cd pingflare
bun install
wrangler d1 create pingflare-db
# Copy the database_id into wrangler.toml
bun run build && bun run deploy
openssl rand -hex 32 | wrangler secret put CRON_SECRET
```

### Configure Monitors (via the web UI after deploy):

After deploying, visit your worker URL, create admin account, then add monitors:

**Group: Core Infrastructure**

| Monitor | URL | Method | Expected | Interval |
|---------|-----|--------|----------|----------|
| API Server | https://api.genofx.com/api/health | GET | 200 | 1m |
| Dashboard | https://dash.genofx.com | GET | 200 | 5m |
| Lumina | https://genofx.com | GET | 200 | 5m |
| CMS | https://cms-corp.genofx.com | GET | 200 | 5m |

**Group: Services**

| Monitor | URL | Method | Expected | Interval |
|---------|-----|--------|----------|----------|
| Functions Router | https://function.genofx.com/ | GET | 200/404 | 1m |
| Pages Router | https://genofx.page/ | GET | 200 | 1m |
| R2 Storage | https://api.genofx.com/api/drive/health | GET | 200 | 5m |
| RDS Database | https://api.genofx.com/api/health/ready | GET | 200 | 1m |

**Group: External Dependencies**

| Monitor | URL | Method | Expected | Interval |
|---------|-----|--------|----------|----------|
| Polar API | https://api.polar.sh/v1/health | GET | 200 | 5m |
| GitHub API | https://api.github.com/rate_limit | GET | 200 | 5m |
| AWS SES | https://email.us-east-1.amazonaws.com | GET | 200/403 | 15m |

### Monitor JSON config (for reference):
```json
{
  "monitors": [
    {
      "name": "API Server",
      "url": "https://api.genofx.com/api/health",
      "method": "GET",
      "expectedStatus": 200,
      "timeout": 10000,
      "interval": 60,
      "severity": "critical",
      "group": "Core Infrastructure",
      "assertions": [
        { "type": "statusCode", "value": 200 },
        { "type": "responseTime", "value": 5000, "comparison": "lessThan" }
      ]
    },
    {
      "name": "Dashboard",
      "url": "https://dash.genofx.com",
      "method": "GET",
      "expectedStatus": 200,
      "timeout": 10000,
      "interval": 300,
      "severity": "major",
      "group": "Core Infrastructure"
    },
    {
      "name": "Functions Router",
      "url": "https://function.genofx.com/",
      "method": "GET",
      "expectedStatus": [200, 404],
      "timeout": 5000,
      "interval": 60,
      "severity": "critical",
      "group": "Services"
    },
    {
      "name": "RDS Database",
      "url": "https://api.genofx.com/api/health/ready",
      "method": "GET",
      "expectedStatus": 200,
      "timeout": 10000,
      "interval": 60,
      "severity": "critical",
      "group": "Services",
      "assertions": [
        { "type": "jsonPath", "path": "$.status", "value": "ok" }
      ]
    },
    {
      "name": "Pages Router",
      "url": "https://genofx.page/",
      "method": "GET",
      "expectedStatus": 200,
      "timeout": 5000,
      "interval": 60,
      "severity": "major",
      "group": "Services"
    },
    {
      "name": "Polar API",
      "url": "https://api.polar.sh/v1/health",
      "method": "GET",
      "expectedStatus": 200,
      "timeout": 10000,
      "interval": 300,
      "severity": "minor",
      "group": "External"
    }
  ],
  "statusPage": {
    "title": "GenofX Status",
    "description": "Real-time status of GenofX services",
    "groups": ["Core Infrastructure", "Services", "External"]
  },
  "notifications": {
    "slack": { "webhookUrl": "YOUR_SLACK_WEBHOOK" },
    "email": { "to": "genofxdotcom@gmail.com" }
  }
}
```

---

## 6. Error Tracking — Simple Logs Explorer

**No need for a full Sentry clone.** A simple structured log → Analytics Engine → SQL query approach:

### Write errors (from backend middleware):
```javascript
// middleware/errorTracker.js
app.use((err, req, res, next) => {
  // Write to Analytics Engine
  writeAnalytics('genofx-errors', {
    blob1: 'api',
    blob2: err.message?.slice(0, 256),
    blob3: req.user?.sub || 'anonymous',
    blob4: req.path,
    blob5: err.stack?.slice(0, 500),
    double1: res.statusCode || 500,
  });
  next(err);
});
```

### Query errors (CMS analytics/errors page reads from AE):
The existing CMS errors page already expects:
- total_errors, unique_errors, affected_users
- error_timeline (array of {time, count})
- error_table (array of {message, count, last_seen})

These can come from Analytics Engine SQL queries. The admin endpoint would query AE instead of RDS.

### Verdict: Simple logs explorer is sufficient.
- Writes: structured events to Analytics Engine (fire-and-forget, async)
- Reads: SQL queries from CMS admin endpoints
- Retention: 90 days (free, automatic)
- No infrastructure to maintain
- No separate error tracking service needed

---

## 7. Implementation Order

### Phase A: Analytics Engine (immediate value, no migration risk)
1. Create Analytics Engine datasets via API
2. Add write middleware to backend (fire-and-forget on every request/error)
3. Update CMS analytics endpoints to query AE instead of RDS tables

### Phase B: Worker consolidation  
1. Move daily summary email to CMS worker (already has AI binding)
2. Move sitemap generation to worker (only needs R2)
3. Remove discontinued crons from backend server.js

### Phase C: D1 for content (after A+B stable)
1. Create D1 database via wrangler
2. Migrate content tables (cms_docs, blog_posts, changelog, ai_models, feature_flags)
3. Create content-serving worker with D1 binding
4. Update Lumina to fetch from worker (or keep API proxy)

### Phase D: Remove CMS repo
1. Verify all CMS functionality runs from worker
2. Move CMS frontend to a subfolder of backend repo (or standalone deploy)
3. Archive cms-corp.genofx.com repo

---

## Summary

| Component | Current | Target | Benefit |
|-----------|---------|--------|---------|
| Health check | CMS worker (every 1m) | Keep | Already edge-native |
| Docs update | CMS worker (daily) | Keep | Already edge-native |
| Analytics data | RDS tables | Analytics Engine | 90-day free, no table bloat |
| Error tracking | Scattered logs | Analytics Engine | Structured, queryable |
| Content (docs/blog) | RDS | D1 | Edge-served, faster |
| Daily email | Backend cron | Worker cron | Remove from Lightsail |
| Sitemap gen | Backend cron | Worker cron | Remove from Lightsail |
| Uptime monitoring | CMS worker basic | Pingflare | Full status page + history |
