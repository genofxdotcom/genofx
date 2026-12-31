# Remaining Implementation Plan

## Status Summary

### DONE:
- ✅ Analytics Engine: Worker deployed with AE binding, backend writes events via /analytics
- ✅ Worker consolidated: health, alerts, docs update, sitemap, AE — all in backend/worker/
- ✅ AI Agent: Compressed prompt + skill resolution + deploy_preview fixed
- ✅ All CMS admin endpoints added (newsletter, analytics, devops, content, coupons)
- ✅ Pingflare webhook receiver built (POST /api/alerts/pingflare)
- ✅ Storage billing system
- ✅ Pricing page redesigned
- ✅ GitHub OAuth secret updated + auto-webhook on connect
- ✅ Docs seeded to DB (fresh v2 content)

### BLOCKED (needs manual AWS Console action):
- ⚠️ Email: IAM user `genofx` needs `AmazonSESFullAccess` policy attached via AWS Console
- Once done: all emails work (alerts, contact, newsletter, docs update notifications, Pingflare)

### NOT DONE YET:

## 1. CMS Collection Editor (Priority: HIGH)
Simple static SPA. No Workers hosting for CMS itself.
- Tech: Vite + React + shadcn/ui (or Ant Design since we already use it)
- Lives in: `backend/cms/` 
- Deploys to: CF Pages as static site (cms-corp.genofx.com)
- Auth: JWT login against existing /api/admin auth
- Features: table list, row CRUD, search, pagination
- Uses existing endpoints: GET/POST/PUT/DELETE /api/admin/collections/:table

## 2. AI Agent Builder UX (Priority: HIGH)
Frontend changes in dash.genofx.com:
- [ ] Resize chat panel to 35% width when preview is active
- [ ] Auto-detect project type from first message (pages/function/database)
- [ ] Show WebContainer preview automatically for pages projects
- [ ] Function test panel (method, URL, headers, body → response)
- [ ] Skills dropdown in builder header
- [ ] Auto-generate project name from first prompt

## 3. Pages Publish Pipeline (Priority: MEDIUM)
- [ ] "Publish" button in builder → create repo + push + GHA
- [ ] GHA deploy workflow template (auto-pushed to user repos)
- [ ] Deploy status polling in Pages detail (already have webhook endpoint)

## 4. Email System (Priority: HIGH — blocked on IAM fix)
- [ ] Verify IAM fix works
- [ ] Test all email paths (contact, alerts, docs update, newsletter)
- [ ] Add email notification to docs auto-update
- [ ] Inbound email receiving (SNS webhook for SES inbound — future)

## 5. Workers Inventory
| Worker | Name | Purpose | Deployed |
|--------|------|---------|----------|
| Health/Analytics | genofx-healthcheck | Health, alerts, docs, sitemap, AE writes | ✅ Yes |
| Pages Router | genofx-pages-router | Serve *.genofx.page from R2 | ✅ Yes (GHA) |
| Function Dispatch | genofx-function-dispatch | Route function.genofx.com to Lambda | ✅ Yes (GHA) |
| API Worker | genofx-api-worker | Various API acceleration (if exists) | Check |

## 6. D1 Migration (Priority: LOW — do after CMS editor works)
- Create D1 database
- Migrate content tables (cms_docs, blog_posts, changelog, feature_flags, ai_models)
- Update content-serving endpoints to read from D1 via worker

## Implementation Order:
1. **NOW**: Build CMS collection editor (simple SPA)
2. **NEXT**: AI Builder UX (frontend changes)
3. **AFTER IAM FIX**: Test emails, enable all notification flows
4. **LATER**: Pages publish pipeline, D1 migration
