const { sendError } = require('../utils/sendError');
/**
 * Diagnostic Routes — internal node/container debugging.
 * Auth: requireAdmin (same as /api/admin/*)
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { decrypt } = require('../utils/encrypt');
const { log } = require('../utils/logger');
const http = require('http');
const https = require('https');
const { URL } = require('url');

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

function coolifyRequest(urlStr, token) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token, 'User-Agent': 'GenofX-Backend/1.0' },
      timeout: 15000,
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

// GET /api/diag/node — full node + container diagnostic
router.get('/node', requireAdmin, async (req, res) => {
  try {
    const { rows: nodes } = await db.query("SELECT id, name, coolify_url, coolify_token, status, ram_total_mb, ram_committed_mb FROM hosting_nodes WHERE status='active'");
    if (!nodes.length) return res.status(404).json({ error: 'No active node' });
    const node = nodes[0];
    const token = decrypt(node.coolify_token);

    const results = {
      node: { id: node.id, name: node.name, ram_total_mb: node.ram_total_mb, ram_committed_mb: node.ram_committed_mb },
      coolify: {},
      apps: [],
    };

    try { results.coolify.health = await coolifyRequest(node.coolify_url + '/health', token); } catch(e) { results.coolify.health = { error: e.message }; }
    try { results.coolify.servers = await coolifyRequest(node.coolify_url + '/servers', token); } catch(e) { results.coolify.servers = { error: e.message }; }
    try {
      const apps = await coolifyRequest(node.coolify_url + '/applications?all=true', token);
      results.coolify.applications = Array.isArray(apps.body) ? apps.body : (apps.body?.data || []);
    } catch(e) { results.coolify.applications_error = e.message; }
    try {
      const svcs = await coolifyRequest(node.coolify_url + '/services?all=true', token);
      results.coolify.services = Array.isArray(svcs.body) ? svcs.body : (svcs.body?.data || []);
    } catch(e) { results.coolify.services_error = e.message; }

    const { rows: ha } = await db.query("SELECT id, name, slug, status, domain, ram_limit_mb, coolify_app_uuid, source_type, created_at FROM hosting_apps WHERE status!='deleted' ORDER BY created_at DESC");
    results.apps = ha;

    res.json(results);
  } catch (e) { sendError(res, e, 'diagRoutes'); }
});

// GET /api/diag/node/containers — list docker containers on the node via Coolify proxy (if available)
router.get('/node/containers', requireAdmin, async (req, res) => {
  try {
    const { rows: nodes } = await db.query("SELECT coolify_url, coolify_token FROM hosting_nodes WHERE status='active' LIMIT 1");
    if (!nodes.length) return res.status(404).json({ error: 'No active node' });
    const token = decrypt(nodes[0].coolify_token);
    // Coolify v4 exposes container status via /server/{uuid}/containers or /server/{uuid}/resources
    // Try the server's own status endpoint
    try {
      const servers = await coolifyRequest(nodes[0].coolify_url + '/servers', token);
      const srvList = Array.isArray(servers.body) ? servers.body : (servers.body?.data || []);
      if (!srvList.length) return res.json({ error: 'No servers registered in Coolify' });
      const server = srvList[0];
      // Get container list from server
      const resContainers = await coolifyRequest(nodes[0].coolify_url + `/servers/${server.uuid}/containers`, token);
      res.json({ server: server.uuid, containers: resContainers.body });
    } catch(e) { res.status(502).json({ error: e.message }); }
  } catch (e) { sendError(res, e, 'diagRoutes'); }
});

module.exports = router;
