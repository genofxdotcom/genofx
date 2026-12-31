/**
 * gitTokenSweep — keeps git provider tokens FRESH so every consumer (repo picker, hosting deploys from private
 * repos, AI-builder repo attach, webhooks…) reads a live token without each of the ~13 query sites needing
 * refresh logic of its own.
 *
 * GitHub App user tokens last 8h, GitLab ~2h. Each tick refreshes connections whose token expires within the
 * next 90 minutes and that still have a usable refresh token. Refresh tokens are single-use; the refresh
 * functions already serialise in-process and compare-and-swap in the DB, so overlapping ticks / PM2 workers
 * can't spend the same token twice.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');
const { refreshGithubToken, refreshGitlabToken } = require('./gitRepoService');

const WINDOW = "90 minutes";
let busy = false;

async function sweepOnce() {
  if (busy) return { skipped: true };
  busy = true;
  const out = { github: 0, gitlab: 0, failed: 0 };
  try {
    const jobs = [
      ['github', refreshGithubToken, `SELECT id, access_token, refresh_token, token_expires_at FROM github_connections
         WHERE is_active AND refresh_token IS NOT NULL AND token_expires_at IS NOT NULL AND token_expires_at < NOW() + INTERVAL '${WINDOW}'
           AND (refresh_token_expires_at IS NULL OR refresh_token_expires_at > NOW()) ORDER BY token_expires_at LIMIT 50`],
      ['gitlab', refreshGitlabToken, `SELECT id, access_token, refresh_token, token_expires_at FROM gitlab_connections
         WHERE is_active AND refresh_token IS NOT NULL AND token_expires_at IS NOT NULL AND token_expires_at < NOW() + INTERVAL '${WINDOW}' ORDER BY token_expires_at LIMIT 50`],
    ];
    for (const [provider, refresh, sql] of jobs) {
      let rows = [];
      try { rows = (await db.query(sql)).rows; }
      catch (e) { if (e.code !== '42703' && e.code !== '42P01') log.warn('[gitTokenSweep] query failed', { provider, error: e.message }); continue; }   // columns not migrated yet
      for (const conn of rows) {
        try { await refresh(conn); out[provider]++; }
        catch (e) { out.failed++; log.warn('[gitTokenSweep] refresh failed', { provider, conn: conn.id, code: e.code, msg: e.message }); }
      }
    }
    if (out.github || out.gitlab) log.info('[gitTokenSweep] refreshed', out);
  } finally { busy = false; }
  return out;
}

function start() {
  setInterval(() => { sweepOnce().catch(() => {}); }, 10 * 60 * 1000);
  setTimeout(() => { sweepOnce().catch(() => {}); }, 45 * 1000);
  log.info('Git token refresh sweep active (every 10 min)');
}

module.exports = { start, sweepOnce };
