const { sendError } = require('../utils/sendError');
/**
 * consoleRoutes.js — advanced GenofX Console endpoints.
 *
 * Mounted at /api/admin/console (behind requireAdmin). Provides:
 *   GET  /users/:key/360            — full 360 view of a user across all services
 *   GET  /resolve-user?key=         — resolve any id/cognito/email -> canonical user card
 *   GET  /row-owner/:table/:id      — given a collection row, find its owning user
 *   GET  /users/:key/annotations    — console-only notes/tags (D1)
 *   POST /users/:key/annotations    — add a note/tag
 *   DELETE /annotations/:id         — remove a note
 *   GET  /audit                     — recent admin audit log (D1)
 *   GET  /users/:key/audit          — audit entries for one user (D1)
 *
 * RDS = source of truth for all business data. D1 (insightsService) = audit,
 * events, annotations and derived rollups only. No overlap.
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const requireAdmin = require('../middleware/requireAdmin');
const { USER_LINK_MAP, GROUP_ORDER } = require('../config/userLinkMap');
const insights = require('../services/insightsService');

const SENSITIVE_USER_FIELDS = [
  'password_hash', 'two_factor_secret', 'two_factor_temp_secret', 'two_factor_backup_codes',
  'email_verification_code', 'password_reset_code', 'pending_email_code',
];
function stripUser(u) {
  if (!u) return u;
  const clean = { ...u };
  for (const f of SENSITIVE_USER_FIELDS) delete clean[f];
  return clean;
}

// Resolve a key (numeric id, cognito_username, or email) to the canonical user row.
async function resolveUser(key) {
  if (key == null) return null;
  const k = String(key);
  // Try numeric id, cognito_username, then email — one query.
  const r = await db.query(
    `SELECT * FROM users
     WHERE id::text = $1 OR cognito_username = $1 OR LOWER(email) = LOWER($1)
     LIMIT 1`,
    [k]
  );
  return r.rows[0] || null;
}

// Build the list of identifiers a user is known by across the mixed-key tables.
function userIdentifiers(user) {
  const ids = [];
  if (user.id != null) ids.push(String(user.id));
  if (user.cognito_username) ids.push(user.cognito_username);
  return [...new Set(ids)];
}

// ─── GET /resolve-user?key= ───────────────────────────────────────────────────
router.get('/resolve-user', requireAdmin, async (req, res) => {
  try {
    const user = await resolveUser(req.query.key);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const clean = stripUser(user);
    res.json({
      user: {
        id: clean.id, cognito_username: clean.cognito_username, email: clean.email,
        username: clean.username, full_name: clean.full_name, avatar_url: clean.avatar_url,
        plan: clean.plan, credit_balance_cents: clean.credit_balance_cents,
        created_at: clean.created_at, last_login_at: clean.last_login_at,
      },
    });
  } catch (e) {
    sendError(res, e, 'consoleRoutes');
  }
});

// ─── GET /row-owner/:table/:id ────────────────────────────────────────────────
// Given a collection row, find the user that owns it (resolves the FK column).
router.get('/row-owner/:table/:id', requireAdmin, async (req, res) => {
  try {
    const { table, id } = req.params;
    const link = USER_LINK_MAP[table];
    if (!link) return res.status(404).json({ error: 'Table not user-linked' });
    // Fetch the row's FK value
    const rowRes = await db.query(`SELECT ${link.column} AS k FROM ${table} WHERE id::text = $1 LIMIT 1`, [id]);
    const fk = rowRes.rows[0]?.k;
    if (fk == null) return res.status(404).json({ error: 'Row or owner not found' });
    const user = await resolveUser(fk);
    if (!user) return res.json({ owner_key: String(fk), user: null });
    const clean = stripUser(user);
    res.json({
      owner_key: String(fk),
      user: {
        id: clean.id, cognito_username: clean.cognito_username, email: clean.email,
        username: clean.username, full_name: clean.full_name, avatar_url: clean.avatar_url, plan: clean.plan,
      },
    });
  } catch (e) {
    sendError(res, e, 'consoleRoutes');
  }
});

// ─── GET /users/:key/360 ──────────────────────────────────────────────────────
router.get('/users/:key/360', requireAdmin, async (req, res) => {
  try {
    const user = await resolveUser(req.params.key);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const ids = userIdentifiers(user);
    const cleanUser = stripUser(user);

    // For each linked table: count + a few recent rows, matching ANY of the user's ids.
    const tableNames = Object.keys(USER_LINK_MAP);
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ');

    const perTable = await Promise.all(tableNames.map(async (t) => {
      const link = USER_LINK_MAP[t];
      try {
        const countR = await db.query(
          `SELECT COUNT(*)::int AS cnt FROM ${t} WHERE ${link.column} IN (${placeholders})`,
          ids
        );
        const cnt = countR.rows[0]?.cnt || 0;
        let recent = [];
        if (cnt > 0) {
          const orderClause = link.order ? `ORDER BY ${link.order} DESC NULLS LAST` : '';
          const recentR = await db.query(
            `SELECT * FROM ${t} WHERE ${link.column} IN (${placeholders}) ${orderClause} LIMIT 5`,
            ids
          );
          recent = recentR.rows;
        }
        return { table: t, group: link.group, label: link.label, count: cnt, recent };
      } catch (e) {
        // Table may not exist / column mismatch — skip gracefully
        if (e.code === '42P01' || e.code === '42703') return null;
        return { table: t, group: link.group, label: link.label, count: 0, recent: [], error: e.code };
      }
    }));

    // Group the results
    const groups = {};
    for (const g of GROUP_ORDER) groups[g] = { group: g, totalCount: 0, tables: [] };
    for (const row of perTable) {
      if (!row) continue;
      const g = groups[row.group] || (groups[row.group] = { group: row.group, totalCount: 0, tables: [] });
      g.totalCount += row.count;
      g.tables.push(row);
    }
    const orderedGroups = GROUP_ORDER.map(g => groups[g]).filter(g => g && g.tables.length);

    // Derived rollup for insights (fire-and-forget to D1)
    const totalServices = orderedGroups.reduce((s, g) => s + (['Hosting','Functions','Pages','Email','AI','Storage'].includes(g.group) ? g.totalCount : 0), 0);
    const buildsGroup = groups['Builds'];
    const aiGroup = groups['AI'];
    insights.upsertRollup({
      userKey: String(user.id),
      numericId: user.id,
      cognitoUsername: user.cognito_username,
      email: user.email,
      totalServices,
      totalBuilds: buildsGroup ? buildsGroup.totalCount : 0,
      totalAiSessions: aiGroup ? aiGroup.totalCount : 0,
      lastActivityAt: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
      activityScore: Math.min(100, totalServices * 2),
    }).catch(() => {});
    insights.logEvent({
      actor: req.user?.email || req.user?.sub, eventType: 'view_user_360',
      entity: 'users', entityId: String(user.id), userKey: String(user.id),
    }).catch(() => {});

    // Annotations + audit for this user (D1)
    const [annotations, audit, rollup] = await Promise.all([
      insights.getAnnotations(String(user.id)).catch(() => []),
      insights.getAuditForUser(String(user.id), 25).catch(() => []),
      insights.getRollup(String(user.id)).catch(() => null),
    ]);

    res.json({
      user: cleanUser,
      identifiers: ids,
      groups: orderedGroups,
      insights: { annotations, audit, rollup },
    });
  } catch (e) {
    sendError(res, e, 'consoleRoutes');
  }
});

// ─── Annotations (D1) ────────────────────────────────────────────────────────
router.get('/users/:key/annotations', requireAdmin, async (req, res) => {
  const user = await resolveUser(req.params.key);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const anns = await insights.getAnnotations(String(user.id)).catch(() => []);
  res.json({ annotations: anns });
});

router.post('/users/:key/annotations', requireAdmin, async (req, res) => {
  const user = await resolveUser(req.params.key);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { note, tag } = req.body || {};
  if (!note && !tag) return res.status(400).json({ error: 'note or tag required' });
  await insights.addAnnotation({ userKey: String(user.id), author: req.user?.email || req.user?.sub, note, tag });
  await insights.logAudit({
    actor: req.user?.email || req.user?.sub, action: 'add_annotation',
    targetTable: 'users', targetId: String(user.id), userKey: String(user.id),
    detail: { note, tag }, ip: req.ip,
  }).catch(() => {});
  const anns = await insights.getAnnotations(String(user.id)).catch(() => []);
  res.status(201).json({ annotations: anns });
});

router.delete('/annotations/:id', requireAdmin, async (req, res) => {
  await insights.deleteAnnotation(parseInt(req.params.id, 10));
  res.json({ deleted: true });
});

// ─── Audit log (D1) ──────────────────────────────────────────────────────────
router.get('/audit', requireAdmin, async (req, res) => {
  const limit = Math.min(500, parseInt(req.query.limit, 10) || 100);
  const rows = await insights.getRecentAudit(limit).catch(() => []);
  res.json({ audit: rows });
});

router.get('/users/:key/audit', requireAdmin, async (req, res) => {
  const user = await resolveUser(req.params.key);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const rows = await insights.getAuditForUser(String(user.id), 100).catch(() => []);
  res.json({ audit: rows });
});

// ─── Link map (for the console UI to know which collections are user-linked) ──
router.get('/link-map', requireAdmin, (req, res) => {
  res.json({ map: USER_LINK_MAP, groupOrder: GROUP_ORDER });
});

// ─── Team management (owner-only) ─────────────────────────────────────────────
const team = require('../services/consoleTeamService');
function collectionKeys() {
  try {
    const admin = require('./adminRoutes');
    const collectionKeysList = Object.keys(admin.COLLECTION_TABLE_MAP || {});
    const contentKeys = Object.keys(admin.CONTENT_TABLE_MAP || {});
    return [...new Set([...collectionKeysList, ...contentKeys])];
  } catch { return []; }
}

function ownerOnly(req, res, next) {
  if (req.console && req.console.isOwner) return next();
  return res.status(403).json({ error: 'Only the owner can manage the team' });
}

// whoami — lets the console UI know the current principal (owner/admin/member + scope).
router.get('/whoami', requireAdmin, (req, res) => {
  res.json({
    email: req.console?.email || req.user?.email,
    role: req.console?.role || 'admin',
    isOwner: !!req.console?.isOwner,
    allowedCollections: req.console?.allowedCollections ?? null,
    ownerConfigured: !!team.ownerEmail(),
  });
});

// Available collections the owner can grant (keys of COLLECTION_TABLE_MAP).
router.get('/team/collections', requireAdmin, ownerOnly, (req, res) => {
  res.json({ collections: collectionKeys() });
});

router.get('/team', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const members = await team.listMembers();
    res.json({ owner: team.ownerEmail() || null, members });
  } catch (e) {
    if (e.code === '42P01') return res.json({ owner: team.ownerEmail() || null, members: [] });
    sendError(res, e, 'consoleRoutes');
  }
});

router.post('/team', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const validCollections = collectionKeys();
    const m = await team.upsertMember({
      email: req.body.email,
      role: req.body.role,
      allowedCollections: req.body.allowed_collections,
      addedBy: req.console?.email,
      validCollections,
    });
    try {
      require('../services/insightsService').logAudit({
        actor: req.console?.email, action: 'team_upsert_member',
        targetTable: 'console_members', targetId: m.email,
        detail: { role: m.role, collections: m.allowed_collections }, ip: req.ip,
      });
    } catch {}
    res.status(201).json({ member: m });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

router.delete('/team/:email', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const ok = await team.removeMember(decodeURIComponent(req.params.email));
    if (!ok) return res.status(404).json({ error: 'Member not found' });
    try {
      require('../services/insightsService').logAudit({
        actor: req.console?.email, action: 'team_remove_member',
        targetTable: 'console_members', targetId: decodeURIComponent(req.params.email), ip: req.ip,
      });
    } catch {}
    res.json({ removed: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Force re-sync of the CF Access allow policy (owner-only, for recovery).
router.post('/team/sync', requireAdmin, ownerOnly, async (req, res) => {
  try { res.json(await team.syncAccessPolicy()); }
  catch (e) { sendError(res, e, 'consoleRoutes'); }
});

// ─── Newsletter (owner only): summary, layouts, audience, live preview, test, send, results ──
const newsletterCampaigns = require('../services/newsletterCampaignService');
const newsletterAudience = require('../services/newsletterAudience');
const newsletterTemplates = require('../services/newsletterTemplates');
const ownerEmail = (req) => req.console?.email || req.user?.email;
const filterOf = (b) => ({ audience: b.audience || 'all', signup_within_days: b.signup_within_days ? parseInt(b.signup_within_days, 10) : null });
const messageOf = (b) => ({ layoutKey: String(b.layout || 'classic'), blocks: Array.isArray(b.blocks) ? b.blocks : [], subject: b.subject ? String(b.subject) : '' });
const sendFailure = (res, e, where) => {
  if (['invalid_message', 'unknown_layout', 'campaign_running'].includes(e.code)) return res.status(e.code === 'campaign_running' ? 409 : 400).json({ error: e.message, code: e.code });
  return sendError(res, e, where);
};

router.get('/newsletter/summary', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const sum = await newsletterCampaigns.summary();
    res.json({ ...sum, overview: await newsletterCampaigns.overview(30), campaigns: await newsletterCampaigns.listCampaigns() });
  } catch (e) { sendError(res, e, 'consoleRoutes'); }
});
// Who the filter reaches
router.post('/newsletter/preview-audience', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const people = await newsletterAudience.recipients(filterOf(req.body || {}));
    res.json({ count: people.length, sample: people.slice(0, 5).map((p) => ({ email: p.email, first_name: p.first_name })) });
  } catch (e) { sendError(res, e, 'consoleRoutes'); }
});
// Live preview: the real render with sample data (same code as a send)
router.post('/newsletter/render', requireAdmin, ownerOnly, (req, res) => {
  try {
    const m = messageOf(req.body || {});
    const v = newsletterTemplates.validateBlocks(m.blocks);
    if (!v.ok) return res.status(400).json({ error: v.error });
    const msg = newsletterCampaigns.messageFor({ campaignId: null, layoutKey: m.layoutKey, blocks: m.blocks, subject: m.subject || 'Preview',
      person: { email: 'sample@example.com', first_name: 'Sam', full_name: 'Sam Rivera', username: 'sam' } });
    res.json({ subject: msg.subject, html: msg.html });
  } catch (e) { sendFailure(res, e, 'consoleRoutes'); }
});
router.post('/newsletter/test', requireAdmin, ownerOnly, async (req, res) => {
  try {
    const m = messageOf(req.body || {});
    res.json(await newsletterCampaigns.sendTest({ ...m, to: ownerEmail(req) }));
  } catch (e) { sendFailure(res, e, 'consoleRoutes'); }
});
router.post('/newsletter/send', requireAdmin, ownerOnly, async (req, res) => {
  if ((req.body || {}).confirm !== 'SEND') return res.status(400).json({ error: 'Type SEND to confirm.' });
  try {
    const m = messageOf(req.body || {});
    const c = await newsletterCampaigns.startCampaign({ ...m, filter: filterOf(req.body || {}), by: ownerEmail(req) });
    res.status(202).json({ campaign: c });
  } catch (e) { sendFailure(res, e, 'consoleRoutes'); }
});

// ─── Polar (owner only, read-only): products, orders, last 30 days ───────────────────────────────
router.get('/polar/overview', requireAdmin, ownerOnly, async (req, res) => {
  try { res.json(await require('../services/polarAdminService').overview()); }
  catch (e) {
    if (e.code === 'polar_not_configured') return res.status(503).json({ error: e.message, code: e.code });
    sendError(res, e, 'consoleRoutes');
  }
});

module.exports = router;
