/**
 * repoImport - make an attached git repository the project's SOURCE.
 *
 * The repo's branch is downloaded as ONE tarball (GitHub /tarball, GitLab /archive.tar.gz), unpacked in memory and
 * written into the project's file_tree. From then on the agent reads it with list_files/read_file, the preview runs it,
 * the analyzer sees it, and edits are pushed back with the existing "Push to GitHub". ai_projects.source_repos records
 * where it came from ({provider, full_name, branch, sha, root}).
 *   - one repo  -> imported at the project root
 *   - several   -> each under its own folder (<repo-name>/), so a frontend repo + an API repo sit side by side
 * Limits keep a project row sane: text files only (binaries are listed, not stored), skip build output and deps.
 */
'use strict';
const zlib = require('zlib');
const db = require('../config/db');
const { log } = require('../utils/logger');
const gitRepos = require('./gitRepoService');

const MAX_FILES = 2500;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|coverage|vendor|target|__pycache__|\.venv|venv|\.idea|\.vscode)\//;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|psd|mp[34]|mov|webm|wav|ogg|flac|zip|gz|tgz|bz2|7z|rar|tar|jar|war|class|exe|dll|so|dylib|bin|wasm|pdf|woff2?|ttf|otf|eot|sqlite|db|pyc)$/i;

class ImportError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Minimal ustar/pax/GNU tar reader -> [{path, data:Buffer}] (regular files only). */
function untar(buf) {
  const out = []; let off = 0; let longName = null; let paxPath = null;
  const str = (b, s, l) => b.toString('utf8', s, s + l).replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((x) => x === 0)) break;
    const name = str(h, 0, 100); const prefix = str(h, 345, 155);
    const size = parseInt(str(h, 124, 12).trim() || '0', 8) || 0;
    const type = String.fromCharCode(h[156] || 48);
    const dataStart = off + 512; const data = buf.subarray(dataStart, dataStart + size);
    off = dataStart + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = str(data, 0, data.length); continue; }
    if (type === 'x') { const m = /\d+ path=([^\n]+)\n/.exec(data.toString('utf8')); paxPath = m ? m[1] : null; continue; }
    if (type === 'g') continue;
    const full = paxPath || longName || (prefix ? `${prefix}/${name}` : name);
    paxPath = null; longName = null;
    if (type === '0' || type === '\0' || type === '7') out.push({ path: full, data });
  }
  return out;
}

const isText = (b) => { const n = Math.min(b.length, 8000); for (let i = 0; i < n; i++) if (b[i] === 0) return false; return true; };

async function connectionFor(userId, provider) {
  const table = provider === 'gitlab' ? 'gitlab_connections' : 'github_connections';
  let r;
  try { r = await db.query(`SELECT id, access_token, refresh_token, token_expires_at FROM ${table} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]); }
  catch (e) { if (e.code !== '42703') throw e; r = await db.query(`SELECT id, access_token FROM ${table} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]); }
  return r.rows[0] || null;
}

async function download(userId, repo) {
  const provider = repo.provider === 'gitlab' ? 'gitlab' : 'github';
  const conn = await connectionFor(userId, provider);
  const ref = repo.default_branch || repo.branch || 'main';
  const fetchArchive = async (token) => {
    const url = provider === 'github'
      ? `https://api.github.com/repos/${repo.full_name}/tarball/${encodeURIComponent(ref)}`
      : `https://gitlab.com/api/v4/projects/${encodeURIComponent(repo.full_name)}/repository/archive.tar.gz?sha=${encodeURIComponent(ref)}`;
    const headers = token ? (provider === 'github' ? { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'GenofX' } : { Authorization: `Bearer ${token}` }) : { 'User-Agent': 'GenofX' };
    return fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(60_000) });
  };
  let res = await fetchArchive(conn && conn.access_token);
  if (res.status === 401 && conn && conn.refresh_token) {
    const fresh = provider === 'github' ? await gitRepos.refreshGithubToken(conn) : await gitRepos.refreshGitlabToken(conn);
    res = await fetchArchive(fresh.access_token);
  }
  if (res.status === 404 || res.status === 403) {
    throw new ImportError('no_access', provider === 'github'
      ? `GenofX can't read ${repo.full_name}. If it is private, give the GenofX GitHub App access to it (GitHub → Settings → Applications → GenofX → Configure), then attach it again.`
      : `GenofX can't read ${repo.full_name} on GitLab (not found or no access).`);
  }
  if (!res.ok) throw new ImportError('upstream', `${provider} returned ${res.status} for ${repo.full_name}`);
  const gz = Buffer.from(await res.arrayBuffer());
  const sha = (res.headers.get('content-disposition') || '').match(/-([0-9a-f]{7,40})\.tar/i)?.[1] || null;
  return { tar: zlib.gunzipSync(gz), sha, ref };
}

/** Unpack -> { files:{path:content}, skipped:{binary:[], large:[], ignored:n}, total } */
function extract(tar, root) {
  const files = {}; const skipped = { binary: [], large: [], ignored: 0, overLimit: 0 }; let total = 0;
  for (const e of untar(tar)) {
    const rel = e.path.split('/').slice(1).join('/');      // strip the "owner-repo-sha/" top folder
    if (!rel || SKIP_DIR.test(rel + '/') || SKIP_DIR.test(rel)) { skipped.ignored++; continue; }
    if (BINARY_EXT.test(rel) || !isText(e.data)) { skipped.binary.push(rel); continue; }
    if (e.data.length > MAX_FILE_BYTES) { skipped.large.push(rel); continue; }
    if (Object.keys(files).length >= MAX_FILES || total + e.data.length > MAX_TOTAL_BYTES) { skipped.overLimit++; continue; }
    files[(root ? root + '/' : '') + rel] = e.data.toString('utf8'); total += e.data.length;
  }
  return { files, skipped, total };
}

const repoKey = (r) => `${r.provider || 'github'}:${String(r.full_name).toLowerCase()}`;

/**
 * Import repos into the project (only those not imported yet). Never throws for one bad repo: returns per-repo results.
 * @returns {[{full_name, ok, files?, root?, sha?, skipped?, error?, code?}]}
 */
async function importRepos(userId, projectId, repos, { emit = () => {} } = {}) {
  const pr = await db.query(`SELECT file_tree, source_repos FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
  if (!pr.rows[0]) throw new ImportError('not_found', 'Project not found');
  const existing = Array.isArray(pr.rows[0].source_repos) ? pr.rows[0].source_repos : [];
  const have = new Set(existing.map(repoKey));
  const todo = repos.filter((r) => r && r.full_name && !have.has(repoKey(r)));
  if (!todo.length) return [];
  const tree = pr.rows[0].file_tree && typeof pr.rows[0].file_tree === 'object' ? { ...pr.rows[0].file_tree } : {};
  const projectEmpty = Object.keys(tree).length === 0;
  const multi = existing.length + todo.length > 1;
  const results = []; const added = [];
  for (const repo of todo) {
    // root: a single repo into an empty project goes to the root; otherwise each repo gets its own folder
    const root = (!multi && projectEmpty) ? '' : repo.full_name.split('/').pop().replace(/[^A-Za-z0-9._-]/g, '-');
    emit({ type: 'progress', message: `Importing ${repo.full_name}…` });
    try {
      const { tar, sha, ref } = await download(userId, repo);
      const { files, skipped, total } = extract(tar, root);
      if (!Object.keys(files).length) throw new ImportError('empty', `${repo.full_name} has no readable source files`);
      Object.assign(tree, files);
      const meta = { provider: repo.provider || 'github', full_name: repo.full_name, branch: ref, sha, root, clone_url: repo.clone_url || null, private: !!repo.private, imported_at: new Date().toISOString(), files: Object.keys(files).length, bytes: total, binary_skipped: skipped.binary.length };
      added.push(meta);
      results.push({ full_name: repo.full_name, ok: true, root, sha, files: meta.files, bytes: total, skipped: { binary: skipped.binary.slice(0, 20), binary_count: skipped.binary.length, large: skipped.large, over_limit: skipped.overLimit } });
    } catch (e) {
      log.warn('[repoImport] failed', { repo: repo.full_name, code: e.code, error: e.message });
      results.push({ full_name: repo.full_name, ok: false, code: e.code || 'error', error: e.message });
    }
  }
  if (added.length) {
    await db.query(`UPDATE ai_projects SET file_tree=$2::jsonb, source_repos=$3::jsonb, updated_at=NOW() WHERE id=$1`, [projectId, JSON.stringify(tree), JSON.stringify([...existing, ...added])]);
  }
  return results;
}

async function removeSource(userId, projectId, fullName, { deleteFiles = false } = {}) {
  const pr = await db.query(`SELECT file_tree, source_repos FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
  if (!pr.rows[0]) throw new ImportError('not_found', 'Project not found');
  const src = Array.isArray(pr.rows[0].source_repos) ? pr.rows[0].source_repos : [];
  const hit = src.find((s) => s.full_name.toLowerCase() === String(fullName).toLowerCase());
  if (!hit) return { removed: false };
  const tree = { ...(pr.rows[0].file_tree || {}) };
  let removedFiles = 0;
  if (deleteFiles && hit.root) for (const p of Object.keys(tree)) if (p.startsWith(hit.root + '/')) { delete tree[p]; removedFiles++; }
  await db.query(`UPDATE ai_projects SET source_repos=$2::jsonb, file_tree=$3::jsonb, updated_at=NOW() WHERE id=$1`, [projectId, JSON.stringify(src.filter((s) => s !== hit)), JSON.stringify(tree)]);
  return { removed: true, removed_files: removedFiles };
}

module.exports = { importRepos, removeSource, untar, extract, ImportError };
