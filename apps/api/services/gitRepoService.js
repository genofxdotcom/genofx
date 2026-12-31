/**
 * gitRepoService — one correct way to list, cache and search a user's repositories (GitHub + GitLab).
 *
 * Why this exists (the old /api/{github,gitlab}/repos handlers had all of these bugs):
 *  - they paged SEQUENTIALLY and, on any mid-way failure, did `if (all.length) break` → silently returned a
 *    truncated list ("only a few repos load") with no signal to the UI;
 *  - they ignored GitHub's X-GitHub-SSO header (org repos hidden by SAML/OAuth-app restrictions);
 *  - GitLab OAuth tokens expire after ~2h and the stored refresh_token was NEVER used → "zero repos", and the
 *    401 handler then deactivated EVERY GitLab connection of the user;
 *  - a bad provider token was returned as HTTP 401, which the dash's useAuthFetch interprets as "your GenofX
 *    session expired" (refresh → clear login → redirect).
 *
 * Design: index once, search the index.
 *   1. page 1 → read the LAST page from `Link: rel="last"` (GitHub) / `x-total-pages` (GitLab);
 *   2. fetch the remaining pages IN PARALLEL (bounded concurrency) with retry/backoff + Retry-After;
 *   3. a page that still fails sets `partial: true` — never a silent truncation;
 *   4. cache the index per connection (TTL), de-duplicate concurrent builds, serve stale on upstream failure;
 *   5. search + rank + paginate on the server over the FULL index, so any repo is findable.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');

const GITHUB_API = 'https://api.github.com';
const GITLAB_BASE = process.env.GITLAB_BASE_URL || 'https://gitlab.com';
const GITLAB_REDIRECT = process.env.GITLAB_REDIRECT_URI || process.env.GITLAB_CALLBACK_URL || 'https://api.genofx.com/api/gitlab/callback';

const PER_PAGE = 100;
const MAX_PAGES = 30;            // 3000 repos ceiling — flagged `truncated` if hit, never silent
const CONCURRENCY = 4;           // parallel page fetches (polite to provider rate limits)
const FRESH_MS = 90_000;         // serve from cache without refetching
const STALE_MS = 15 * 60_000;    // if upstream fails, serve a cached index this old (flagged stale)
const HTTP_TRIES = 3;
const HTTP_TIMEOUT_MS = 15_000;
const CACHE_MAX = 200;

/** Error carrying a machine-readable `code` the UI can act on. */
class GitError extends Error {
  constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── HTTP with retry ─────────────────────────────────────────────────────────────────────────────────
async function http(url, headers, { tries = HTTP_TRIES } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < tries; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    } catch (e) {                                   // network error / timeout → retry
      lastErr = new GitError('upstream', `Could not reach the git provider (${e.name === 'TimeoutError' ? 'timeout' : e.message})`);
      if (attempt < tries - 1) await sleep(300 * 2 ** attempt + Math.random() * 150);
      continue;
    }
    if (res.ok) return res;
    if (res.status === 401) throw new GitError('token_invalid', 'The git provider rejected the access token', { status: 401 });

    const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
    const rlRemaining = res.headers.get('x-ratelimit-remaining');
    const rateLimited = res.status === 429 || (res.status === 403 && (rlRemaining === '0' || retryAfter > 0));
    if (rateLimited) {
      const reset = parseInt(res.headers.get('x-ratelimit-reset') || '0', 10);
      const waitS = retryAfter || (reset ? Math.max(0, reset - Math.floor(Date.now() / 1000)) : 0);
      lastErr = new GitError('rate_limited', 'The git provider is rate-limiting requests — try again shortly', { status: res.status, retryAfter: waitS || 60 });
      if (waitS > 0 && waitS <= 4 && attempt < tries - 1) { await sleep(waitS * 1000); continue; }   // short wait → retry
      throw lastErr;                                                                                // long wait → surface it
    }
    if (res.status === 403) throw new GitError('forbidden', 'The git provider denied access (check the app’s permissions)', { status: 403 });
    if (res.status >= 500 && attempt < tries - 1) {
      lastErr = new GitError('upstream', `Git provider error (${res.status})`, { status: res.status });
      await sleep(300 * 2 ** attempt + Math.random() * 150);
      continue;
    }
    throw new GitError('upstream', `Git provider error (${res.status})`, { status: res.status });
  }
  throw lastErr || new GitError('upstream', 'Git provider request failed');
}

/** Run `fn` over `items` with at most `limit` in flight; never rejects (returns per-item outcome). */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = { ok: true, value: await fn(items[idx], idx) }; }
      catch (error) { out[idx] = { ok: false, error }; }
    }
  }));
  return out;
}

const range = (a, b) => (b < a ? [] : Array.from({ length: b - a + 1 }, (_, i) => a + i));
const parseLastPage = (link) => { const m = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link || ''); return m ? parseInt(m[1], 10) : 0; };

// ── Normalisers ───────────────────────────────────────────────────────────────────────────────────────
const clip = (s, n) => (s ? String(s).slice(0, n) : '');
const normGithub = (r, appAccess = null) => ({
  app_access: appAccess,   // GitHub App tokens only: can the GenofX app read this repo? (null = not applicable)
  id: String(r.id), provider: 'github', full_name: r.full_name, name: r.name, owner: r.owner && r.owner.login,
  private: !!r.private, fork: !!r.fork, archived: !!r.archived, default_branch: r.default_branch || 'main',
  html_url: r.html_url, clone_url: r.clone_url || `${r.html_url}.git`, language: r.language || null,
  updated_at: r.pushed_at || r.updated_at || null, description: clip(r.description, 140),
});
const normGitlab = (p) => ({
  id: String(p.id), provider: 'gitlab', full_name: p.path_with_namespace, name: p.name,
  owner: (p.namespace && (p.namespace.full_path || p.namespace.path)) || String(p.path_with_namespace || '').split('/')[0],
  private: p.visibility !== 'public', fork: !!p.forked_from_project, archived: !!p.archived,
  default_branch: p.default_branch || 'main', html_url: p.web_url, clone_url: p.http_url_to_repo, language: null,
  updated_at: p.last_activity_at || p.updated_at || null, description: clip(p.description, 140),
});

// ── GitHub token refresh ──────────────────────────────────────────────────────────────────────────────
// GenofX is a GitHub *App* (client id Iv23…, tokens ghu_…): user access tokens EXPIRE after 8 hours and come
// with a single-use refresh token (valid ~6 months). The old callback discarded the refresh token, so every
// connection silently died 8h after connecting ("Bad credentials" → zero repos until you reconnect).
// Refresh tokens are single-use ⇒ (a) de-dupe concurrent refreshes in-process, (b) compare-and-swap in the DB
// so two PM2 processes can't both spend the same token and lock the user out.
const ghRefreshing = new Map();
async function refreshGithubToken(conn) {
  if (ghRefreshing.has(conn.id)) return ghRefreshing.get(conn.id);
  const p = (async () => {
    if (!conn.refresh_token) throw new GitError('reconnect_required', 'GitHub session expired — reconnect your account');
    const { INFRA } = require('../config/plans');
    const res = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: INFRA.github_client_id, client_secret: process.env.GITHUB_CLIENT_SECRET || '', grant_type: 'refresh_token', refresh_token: conn.refresh_token }),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch((e) => { throw new GitError('upstream', `Could not reach GitHub to refresh the token (${e.message})`); });
    const data = await res.json().catch(() => ({}));
    if (!data.access_token) {
      // GitHub answers 200 + {error:'bad_refresh_token'} when the refresh token is spent/revoked/expired.
      if (data.error === 'bad_refresh_token' || data.error === 'invalid_grant' || data.error === 'unauthorized_client') {
        // Another process may have just rotated it (CAS loser) — re-read before declaring this dead.
        const cur = await db.query(`SELECT access_token, refresh_token, token_expires_at FROM github_connections WHERE id=$1`, [conn.id]).catch(() => ({ rows: [] }));
        if (cur.rows[0] && cur.rows[0].refresh_token && cur.rows[0].refresh_token !== conn.refresh_token) { Object.assign(conn, cur.rows[0]); return conn; }
        await db.query(`UPDATE github_connections SET is_active=false, updated_at=NOW() WHERE id=$1`, [conn.id]).catch(() => {});
        throw new GitError('reconnect_required', 'GitHub session expired — reconnect your account');
      }
      throw new GitError('upstream', `GitHub refused the token refresh (${data.error || res.status})`);
    }
    const expiresAt = data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null;
    const refreshExpiresAt = data.refresh_token_expires_in ? new Date(Date.now() + data.refresh_token_expires_in * 1000) : null;
    const upd = await db.query(
      `UPDATE github_connections SET access_token=$1, refresh_token=COALESCE($2, refresh_token), token_expires_at=$3, refresh_token_expires_at=COALESCE($4, refresh_token_expires_at), updated_at=NOW()
        WHERE id=$5 AND refresh_token=$6 RETURNING id`,
      [data.access_token, data.refresh_token || null, expiresAt, refreshExpiresAt, conn.id, conn.refresh_token]);
    if (!upd.rows[0]) {   // lost the race: another process already rotated it → use theirs
      const cur = await db.query(`SELECT access_token, refresh_token, token_expires_at FROM github_connections WHERE id=$1`, [conn.id]);
      if (cur.rows[0]) Object.assign(conn, cur.rows[0]);
      return conn;
    }
    conn.access_token = data.access_token; conn.refresh_token = data.refresh_token || conn.refresh_token; conn.token_expires_at = expiresAt;
    log.info('[gitRepos] github token refreshed', { conn: conn.id });
    return conn;
  })().finally(() => ghRefreshing.delete(conn.id));
  ghRefreshing.set(conn.id, p);
  return p;
}

// ── GitHub index ──────────────────────────────────────────────────────────────────────────────────────
const ghHeaders = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'GenofX' });

/** Classic OAuth tokens (gho_…): everything the user can see, via /user/repos. */
async function githubOAuthIndex(headers) {
  // affiliation (NOT type) so org repos are explicit; sorted by recent push so the default view is useful.
  const url = (page) => `${GITHUB_API}/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&direction=desc&per_page=${PER_PAGE}&page=${page}`;
  const first = await http(url(1), headers);
  const firstBatch = await first.json();
  if (!Array.isArray(firstBatch)) throw new GitError('upstream', 'Unexpected response from GitHub');
  const lastRaw = parseLastPage(first.headers.get('link')) || 1;
  const last = Math.min(lastRaw, MAX_PAGES);
  const sso = first.headers.get('x-github-sso') || '';
  const results = await pool(range(2, last), CONCURRENCY, async (page) => (await (await http(url(page), headers)).json()));
  const tokenDead = results.find((r) => !r.ok && r.error && r.error.code === 'token_invalid');
  if (tokenDead) throw tokenDead.error;
  const batches = [firstBatch, ...results.filter((r) => r.ok && Array.isArray(r.value)).map((r) => r.value)];
  const failedPages = results.filter((r) => !r.ok || !Array.isArray(r.value)).length;
  const seen = new Set(); const repos = [];
  for (const r of batches.flat()) { if (r && !seen.has(r.id)) { seen.add(r.id); repos.push(normGithub(r)); } }
  return { repos, partial: failedPages > 0, failedPages, truncated: lastRaw > MAX_PAGES, ssoPartial: /partial-results/i.test(sso), installations: null, noInstallation: false, authKind: 'oauth' };
}

/**
 * GitHub App user tokens (ghu_…): the app can only see repositories in the installations it is installed on, so
 * `/user/repos` is NOT the complete answer. The documented enumeration is
 *   GET /user/installations  →  GET /user/installations/{id}/repositories   (each paginated, total_count given)
 * We also return the installations (account, "all"/"selected", configure URL) so the UI can explain exactly why a
 * repo is missing and link straight to where access is granted.
 */
async function githubAppIndex(headers) {
  // (a) which repositories the APP can read — the installations it is installed on
  const installationIndex = async () => {
    const insts = [];
    for (let page = 1; page <= 5; page++) {
      const d = await (await http(`${GITHUB_API}/user/installations?per_page=100&page=${page}`, headers)).json();
      const list = Array.isArray(d.installations) ? d.installations : [];
      insts.push(...list);
      if (!list.length || insts.length >= (d.total_count || 0)) break;
    }
    const raw = []; const installations = []; let failedPages = 0; let truncated = false;
    for (const inst of insts) {
      const meta = { id: inst.id, account: inst.account && inst.account.login, type: inst.account && inst.account.type, selection: inst.repository_selection, configure_url: inst.html_url };
      const url = (pg) => `${GITHUB_API}/user/installations/${inst.id}/repositories?per_page=${PER_PAGE}&page=${pg}`;
      let first;
      try { first = await (await http(url(1), headers)).json(); }
      catch (e) { if (e.code === 'token_invalid') throw e; failedPages++; installations.push({ ...meta, repo_count: 0, failed: true }); continue; }
      const firstRepos = Array.isArray(first.repositories) ? first.repositories : [];
      const lastRaw = Math.max(1, Math.ceil((first.total_count || firstRepos.length) / PER_PAGE));
      const last = Math.min(lastRaw, MAX_PAGES); if (lastRaw > MAX_PAGES) truncated = true;
      const rest = await pool(range(2, last), CONCURRENCY, async (pg) => (await (await http(url(pg), headers)).json()).repositories);
      const dead = rest.find((r) => !r.ok && r.error && r.error.code === 'token_invalid'); if (dead) throw dead.error;
      failedPages += rest.filter((r) => !r.ok || !Array.isArray(r.value)).length;
      const repos = [firstRepos, ...rest.filter((r) => r.ok && Array.isArray(r.value)).map((r) => r.value)].flat();
      raw.push(...repos);
      installations.push({ ...meta, repo_count: repos.length });
    }
    return { raw, installations, failedPages, truncated, noInstallation: insts.length === 0 };
  };

  // (b) everything the USER can see. A GitHub App user token can still list the user's repositories (verified against a
  //     real account: 65 repos visible while the app had 0 selected). Showing only (a) made the picker say "zero
  //     repositories" for anyone who installed the app with "Only select repositories" and picked none.
  const [instRes, userRes] = await Promise.allSettled([installationIndex(), githubOAuthIndex(headers)]);
  for (const r of [instRes, userRes]) if (r.status === 'rejected' && r.reason && r.reason.code === 'token_invalid') throw r.reason;
  if (instRes.status === 'rejected' && userRes.status === 'rejected') throw instRes.reason;

  const inst = instRes.status === 'fulfilled' ? instRes.value : { raw: [], installations: [], failedPages: 1, truncated: false, noInstallation: false };
  const appIds = new Set(inst.raw.map((r) => r.id));
  const seen = new Set(); const repos = [];
  if (userRes.status === 'fulfilled') for (const r of userRes.value.repos) { if (!seen.has(r.id)) { seen.add(r.id); repos.push({ ...r, app_access: appIds.has(Number(r.id)) || appIds.has(r.id) }); } }
  for (const r of inst.raw) { const id = String(r.id); if (!seen.has(id)) { seen.add(id); repos.push(normGithub(r, true)); } }   // app-visible but not in the user listing (rare)
  repos.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

  const failedPages = inst.failedPages + (userRes.status === 'fulfilled' ? userRes.value.failedPages : 0);
  const privateWithoutAccess = repos.filter((r) => r.private && r.app_access === false).length;
  return {
    repos, partial: failedPages > 0, failedPages, truncated: inst.truncated || (userRes.status === 'fulfilled' && userRes.value.truncated),
    ssoPartial: userRes.status === 'fulfilled' && userRes.value.ssoPartial,
    installations: inst.installations, noInstallation: inst.noInstallation, authKind: 'app',
    appAccessCount: repos.filter((r) => r.app_access).length, privateWithoutAccess,
  };
}

async function githubIndexOnce(conn) {
  const headers = ghHeaders(conn.access_token);
  return /^ghu_/.test(conn.access_token || '') ? githubAppIndex(headers) : githubOAuthIndex(headers);
}

async function fetchGithubIndex(conn) {
  // proactive: refresh just before it expires; reactive: one refresh+retry on a 401
  if (conn.refresh_token && conn.token_expires_at && new Date(conn.token_expires_at).getTime() - Date.now() < 60_000) await refreshGithubToken(conn);
  try { return await githubIndexOnce(conn); }
  catch (e) {
    if (e.code === 'token_invalid' && conn.refresh_token) { await refreshGithubToken(conn); return githubIndexOnce(conn); }
    throw e;
  }
}

// ── GitLab token refresh (single-use refresh tokens ⇒ de-duplicate concurrent refreshes) ────────────────
const refreshing = new Map();
async function refreshGitlabToken(conn) {
  if (refreshing.has(conn.id)) return refreshing.get(conn.id);
  const p = (async () => {
    if (!conn.refresh_token) throw new GitError('reconnect_required', 'GitLab session expired — reconnect your account');
    const res = await fetch(`${GITLAB_BASE}/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: process.env.GITLAB_CLIENT_ID || '', client_secret: process.env.GITLAB_CLIENT_SECRET || '', refresh_token: conn.refresh_token, grant_type: 'refresh_token', redirect_uri: GITLAB_REDIRECT }),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch((e) => { throw new GitError('upstream', `Could not reach GitLab to refresh the token (${e.message})`); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      // refresh token revoked/expired → only THIS connection needs reconnecting (old code killed all of them)
      await db.query(`UPDATE gitlab_connections SET is_active=false, updated_at=NOW() WHERE id=$1`, [conn.id]).catch(() => {});
      throw new GitError('reconnect_required', 'GitLab session expired — reconnect your account');
    }
    const expiresAt = data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null;
    await db.query(
      `UPDATE gitlab_connections SET access_token=$1, refresh_token=COALESCE($2, refresh_token), token_expires_at=$3, updated_at=NOW() WHERE id=$4`,
      [data.access_token, data.refresh_token || null, expiresAt, conn.id]);
    conn.access_token = data.access_token; conn.refresh_token = data.refresh_token || conn.refresh_token; conn.token_expires_at = expiresAt;
    return conn;
  })().finally(() => refreshing.delete(conn.id));
  refreshing.set(conn.id, p);
  return p;
}

async function fetchGitlabIndex(conn) {
  // proactive refresh when the token is (nearly) expired
  if (conn.token_expires_at && new Date(conn.token_expires_at).getTime() - Date.now() < 60_000 && conn.refresh_token) await refreshGitlabToken(conn);

  const call = async (page) => {
    const get = () => http(`${GITLAB_BASE}/api/v4/projects?membership=true&order_by=last_activity_at&sort=desc&per_page=${PER_PAGE}&page=${page}`, { Authorization: `Bearer ${conn.access_token}` });
    try { return await get(); }
    catch (e) {
      if (e.code === 'token_invalid') { await refreshGitlabToken(conn); return get(); }   // reactive refresh, once
      throw e;
    }
  };
  let first;
  try { first = await call(1); }
  catch (e) {
    if (e.code === 'token_invalid') {   // refresh already tried inside call(); a second 401 means it is really dead
      await db.query(`UPDATE gitlab_connections SET is_active=false, updated_at=NOW() WHERE id=$1`, [conn.id]).catch(() => {});
      throw new GitError('reconnect_required', 'GitLab session expired — reconnect your account');
    }
    throw e;
  }
  const firstBatch = await first.json();
  if (!Array.isArray(firstBatch)) throw new GitError('upstream', 'Unexpected response from GitLab');
  const lastRaw = parseInt(first.headers.get('x-total-pages') || '1', 10) || 1;
  const last = Math.min(lastRaw, MAX_PAGES);
  const results = await pool(range(2, last), CONCURRENCY, async (page) => (await (await call(page)).json()));
  const batches = [firstBatch, ...results.filter((r) => r.ok && Array.isArray(r.value)).map((r) => r.value)];
  const failedPages = results.filter((r) => !r.ok || !Array.isArray(r.value)).length;
  if (failedPages) log.warn('[gitRepos] gitlab pages failed', { failedPages, last, conn: conn.id });
  const seen = new Set(); const repos = [];
  for (const p of batches.flat()) { if (p && !seen.has(p.id)) { seen.add(p.id); repos.push(normGitlab(p)); } }
  return { repos, partial: failedPages > 0, failedPages, truncated: lastRaw > MAX_PAGES, ssoPartial: false };
}

// ── Index cache (fresh TTL, stale-on-error, in-flight de-dupe) ────────────────────────────────────────
const cache = new Map();      // key -> { at, data }
const inflight = new Map();   // key -> Promise<data>
const fetchers = { github: fetchGithubIndex, gitlab: fetchGitlabIndex };

function remember(key, data) {
  cache.set(key, { at: Date.now(), data });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);   // evict oldest
}

async function getIndex(provider, conn, { refresh = false } = {}) {
  const key = `${provider}:${conn.id}`;
  const hit = cache.get(key);
  if (hit && !refresh && Date.now() - hit.at < FRESH_MS) return { ...hit.data, fetchedAt: hit.at, stale: false };
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const data = await fetchers[provider](conn);
      // never replace a good index with a worse (partial/empty) one when we still have a usable cached copy
      if (hit && data.partial && data.repos.length < hit.data.repos.length) return { ...hit.data, fetchedAt: hit.at, stale: true, partial: true };
      remember(key, data);
      return { ...data, fetchedAt: Date.now(), stale: false };
    } catch (e) {
      if (hit && Date.now() - hit.at < STALE_MS && e.code !== 'reconnect_required' && e.code !== 'token_invalid') {
        log.warn('[gitRepos] upstream failed, serving stale index', { provider, code: e.code });
        return { ...hit.data, fetchedAt: hit.at, stale: true };
      }
      cache.delete(key);
      throw e;
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

// ── Search + rank ─────────────────────────────────────────────────────────────────────────────────────
/**
 * Search matches the REPOSITORY NAME only (the part after "owner/"). Matching the owner too made every repo a hit for
 * "truehannan" and buried the one you wanted. Exception, on purpose: a query containing "/" is an explicit
 * "owner/name" filter (useful with orgs), e.g. "acme/api" = owner starts with "acme" AND name matches "api".
 * Every whitespace-separated token must appear in the name. Ranking: exact > prefix > word-start > contains.
 * Ties keep the API order (most recently pushed first).
 */
function searchRepos(repos, q) {
  let query = String(q || '').toLowerCase().trim();
  if (!query) return repos;
  let ownerQ = null;
  const slash = query.indexOf('/');
  if (slash >= 0) { ownerQ = query.slice(0, slash).trim() || null; query = query.slice(slash + 1).trim(); }
  const tokens = query.split(/\s+/).filter(Boolean);
  if (!tokens.length && !ownerQ) return repos;
  const scored = [];
  repos.forEach((r, idx) => {
    const name = (r.name || r.full_name.split('/').pop() || '').toLowerCase();
    if (ownerQ) {
      const owner = (r.owner || r.full_name.split('/')[0] || '').toLowerCase();
      if (!owner.startsWith(ownerQ)) return;
    }
    let score = 0;
    for (const t of tokens) {
      let s = 0;
      if (name === t) s = 100;
      else if (name.startsWith(t)) s = 60;
      else if (new RegExp(`[-_.]${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name)) s = 45;   // word start: "manager" in "social-media-manager"
      else if (name.includes(t)) s = 30;
      if (!s) return;                       // a token is not in the repo name -> not a result
      score += s;
    }
    scored.push({ r, score, idx });
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((x) => x.r);
}

// ── Connection lookup ─────────────────────────────────────────────────────────────────────────────────
const UUID = /^[0-9a-f-]{36}$/i;
async function loadConnection(userId, provider, accountId) {
  const table = provider === 'github' ? 'github_connections' : 'gitlab_connections';
  const run = async (cols) => (accountId && UUID.test(accountId)
    ? db.query(`SELECT ${cols} FROM ${table} WHERE id=$1 AND user_id=$2 AND is_active=true LIMIT 1`, [accountId, userId])
    : db.query(`SELECT ${cols} FROM ${table} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]));
  let q;
  try { q = await run('id, access_token, refresh_token, token_expires_at'); }
  catch (e) {
    if (e.code !== '42703') throw e;                // refresh columns not migrated yet → still list with the plain token
    q = await run('id, access_token');
  }
  if (!q.rows[0]) throw new GitError('not_connected', `${provider === 'github' ? 'GitHub' : 'GitLab'} is not connected`);
  return q.rows[0];
}

/** Mark ONE connection inactive (the old code deleted/deactivated every connection the user had). */
async function deactivate(provider, connId) {
  const table = provider === 'github' ? 'github_connections' : 'gitlab_connections';
  await db.query(`UPDATE ${table} SET is_active=false, updated_at=NOW() WHERE id=$1`, [connId]).catch(() => {});
}

async function listRepos({ userId, provider, accountId, q = '', offset = 0, limit = 50, refresh = false }) {
  if (!fetchers[provider]) throw new GitError('bad_request', 'Unknown provider');
  const conn = await loadConnection(userId, provider, accountId);
  let idx;
  try { idx = await getIndex(provider, conn, { refresh }); }
  catch (e) {
    if (e.code === 'token_invalid' && provider === 'github') { await deactivate('github', conn.id); throw new GitError('reconnect_required', 'GitHub session expired — reconnect your account'); }
    throw e;
  }
  const matchedList = searchRepos(idx.repos, q);
  const page = matchedList.slice(offset, offset + limit);
  return {
    provider, account_id: conn.id, q, total: idx.repos.length, matched: matchedList.length, offset, limit,
    has_more: offset + page.length < matchedList.length, repos: page,
    partial: !!idx.partial, failed_pages: idx.failedPages || 0, truncated: !!idx.truncated,
    sso_partial: !!idx.ssoPartial, stale: !!idx.stale, fetched_at: new Date(idx.fetchedAt).toISOString(),
    auth_kind: idx.authKind || null,
    app_access_count: idx.appAccessCount ?? null,                // repos the GenofX GitHub App can read (App tokens only)
    private_without_access: idx.privateWithoutAccess ?? 0,       // private repos the user can see but the app cannot read yet
    installations: idx.installations || null,          // GitHub App only: where the app is installed (+ configure links)
    no_installation: !!idx.noInstallation,             // authorised but the app is installed nowhere → 0 repos by design
    manage_url: provider === 'github' ? 'https://github.com/settings/installations' : null,
  };
}

function _resetForTests() { cache.clear(); inflight.clear(); refreshing.clear(); ghRefreshing.clear(); }

module.exports = { listRepos, searchRepos, getIndex, GitError, parseLastPage, refreshGithubToken, refreshGitlabToken, _resetForTests, _fetchers: fetchers, _normGithub: normGithub };
