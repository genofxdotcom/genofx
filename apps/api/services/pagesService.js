/**
 * pagesService — Pages storage with DEPLOYMENT ISOLATION (Cloudflare Pages model).
 *
 * Every deploy writes to its own directory:
 *   pages/{userId}/{slug}/deploys/{deploymentId}/…
 * The site row's current_deployment_id points at the live one. Going live, rolling
 * back, previewing = pointer/dir changes; old files stay until trimmed (last 5).
 * Pre-isolation sites (files at the flat pages/{userId}/{slug}/ prefix) keep serving
 * until their next deploy — the router falls back to the flat prefix when the
 * pointer is NULL, so nothing breaks on upgrade.
 *
 * The runner/zip/upload/publish flows all land here; activation is atomic.
 */
const { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const path = require('path');
const { log } = require('../utils/logger');
const db = require('../config/db');

const R2_BUCKET = process.env.R2_BUCKET || 'genofx-storage';
const s3 = new S3Client({
  region: process.env.R2_REGION || 'auto',
  endpoint: process.env.R2_ENDPOINT || 'https://a6332bc49fbc3227b1e13f1c09fdaec0.r2.cloudflarestorage.com',
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});

const deployPrefix = (userId, slug, deploymentId) => `pages/${userId}/${slug}/deploys/${deploymentId}/`;

// one-time idempotent column ensure (cheap: IF NOT EXISTS, runs at boot)
require('../config/db').query(`
  ALTER TABLE site_deployments ADD COLUMN IF NOT EXISTS r2_prefix TEXT, ADD COLUMN IF NOT EXISTS files_manifest JSONB,
    ADD COLUMN IF NOT EXISTS preview_slug TEXT, ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
  ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS current_deployment_id TEXT;
  CREATE TABLE IF NOT EXISTS worker_versions (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, worker_id TEXT NOT NULL, version INT NOT NULL,
    code TEXT NOT NULL, config JSONB DEFAULT '{}'::jsonb, wrangler_toml TEXT, created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (worker_id, version));
`).catch(() => {});
const legacyPrefix = (userId, slug) => `pages/${userId}/${slug}/`;
/** First-level preview subdomain — free TLS under the *.genofx.page wildcard. */
const previewSlug = (siteSlug, deploymentId) => `preview-${siteSlug}-${String(deploymentId).replace(/-/g, '').slice(0, 8)}`;

const KEEP_DEPLOYS = 5;

// ─── Upload one deployment (files land in its own dir; activate to go live) ────
// If no deploymentId is given, one is created (publish flows) — so EVERY upload
// is isolated, and activation is the only live-affecting step.
async function uploadSiteFiles({ userId, siteSlug, siteId, deploymentId, files, activate = true }) {
  if (!deploymentId) {
    deploymentId = require('uuid').v4();
    await db.query(`INSERT INTO site_deployments (id, site_id, user_id, status) VALUES ($1,$2,$3,'uploading')`, [deploymentId, siteId, userId])
      .catch(async () => { await db.query(`ALTER TABLE site_deployments ADD COLUMN IF NOT EXISTS files_manifest JSONB`); });
  }
  const prefix = deployPrefix(userId, siteSlug, deploymentId);
  let totalBytes = 0, uploaded = 0;
  const manifest = [];

  for (const file of files) {
    const key = `${prefix}${file.path}`;
    await s3.send(new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      Body: file.content,
      ContentType: file.contentType || guessMimeType(file.path),
    }));
    totalBytes += file.content.length;
    uploaded++;
    if (manifest.length < 2000) manifest.push(file.path); // ponytail: manifest cap, full list lives in R2 anyway
  }

  await db.query(
    `UPDATE site_deployments SET status=$2, files_uploaded=$3, size_bytes=$4, completed_at=NOW(),
       r2_prefix=$5, files_manifest=$6, preview_slug=$7
     WHERE id=$1`,
    [deploymentId, 'uploaded', uploaded, totalBytes, prefix, JSON.stringify(manifest), previewSlug(siteSlug, deploymentId)]
  ).catch(async (e) => {
    if (e.code === '42703') {
      await db.query(`ALTER TABLE site_deployments ADD COLUMN IF NOT EXISTS r2_prefix TEXT, ADD COLUMN IF NOT EXISTS files_manifest JSONB, ADD COLUMN IF NOT EXISTS preview_slug TEXT`);
      await db.query(`UPDATE site_deployments SET status='uploaded', files_uploaded=$2, size_bytes=$3, completed_at=NOW(), r2_prefix=$4, files_manifest=$5, preview_slug=$6 WHERE id=$1`,
        [deploymentId, uploaded, totalBytes, prefix, JSON.stringify(manifest), previewSlug(siteSlug, deploymentId)]);
    } else throw e;
  });

  if (activate) await activateDeployment({ siteId, deploymentId, filesCount: uploaded, totalBytes });
  log.info('[Pages] deployment uploaded', { siteSlug, deploymentId, files: uploaded, bytes: totalBytes, activated: activate });
  return { filesUploaded: uploaded, totalBytes, deploymentId, previewSlug: previewSlug(siteSlug, deploymentId) };
}

/** Atomic cutover: point the site at a deployment. Rollback = same call with an old id. */
async function activateDeployment({ siteId, deploymentId, filesCount = null, totalBytes = null }) {
  const dep = (await db.query(`SELECT id, status, size_bytes, files_uploaded FROM site_deployments WHERE id=$1 AND site_id=$2`, [deploymentId, siteId])).rows[0];
  if (!dep) throw Object.assign(new Error('Deployment not found for this site'), { status: 404 });
  // Only a deployment that actually produced files can go live. A failed or in-progress build must never replace the live site.
  if (!['success', 'uploaded', 'live', 'active'].includes(dep.status)) throw Object.assign(new Error(`Cannot activate a ${dep.status} deployment`), { status: 409 });
  await db.query(`UPDATE site_deployments SET activated_at=NOW() WHERE id=$1`, [deploymentId]);
  const r = await db.query(
    `UPDATE user_sites SET current_deployment_id=$2, status='live', last_deployed_at=NOW(), updated_at=NOW(),
       file_count=COALESCE($3, file_count), storage_bytes=COALESCE($4, storage_bytes)
     WHERE id=$1 RETURNING slug`,
    [siteId, deploymentId, filesCount, totalBytes]
  ).catch(async (e) => {
    if (e.code === '42703') {
      await db.query(`ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS current_deployment_id TEXT`);
      return await db.query(`UPDATE user_sites SET current_deployment_id=$2, status='live', last_deployed_at=NOW(), updated_at=NOW(), file_count=COALESCE($3, file_count), storage_bytes=COALESCE($4, storage_bytes) WHERE id=$1 RETURNING slug`, [siteId, deploymentId, filesCount, totalBytes]);
    }
    throw e;
  });
  // storage meter on the site's live size (idempotent enough: per activation)
  try { require('./meterService').record(siteId && (await db.query(`SELECT user_id FROM user_sites WHERE id=$1`, [siteId])).rows[0]?.user_id, 'pages', 'storage', (totalBytes || dep.size_bytes || 0) / (1024 * 1024 * 1024)); } catch {}
  // trim old deployments (keep newest KEEP_DEPLOYS; never the active one)
  trimDeploys(siteId, deploymentId).catch(() => {});
  return { slug: r.rows[0]?.slug };
}

/** Drop R2 dirs + rows of deploys beyond the newest KEEP_DEPLOYS (never the active). */
async function trimDeploys(siteId, activeId) {
  const r = await db.query(
    `SELECT id, r2_prefix FROM site_deployments WHERE site_id=$1 AND id<>$2 ORDER BY created_at DESC`,
    [siteId, activeId]
  ).catch(() => ({ rows: [] }));
  for (const d of r.rows.slice(KEEP_DEPLOYS - 1)) {
    if (d.r2_prefix) await purgePrefix(d.r2_prefix).catch(() => {});
    await db.query(`DELETE FROM site_deployments WHERE id=$1`, [d.id]).catch(() => {});
  }
}

/** Delete ALL files for a site (every deployment dir + legacy flat prefix). Paginated. */
async function deleteSiteFiles(userId, siteSlug) {
  await purgePrefix(legacyPrefix(userId, siteSlug));
  await purgePrefix(`pages/${userId}/${siteSlug}/deploys/`);
  log.info('[Pages] Site files deleted', { siteSlug });
}

async function purgePrefix(prefix) {
  let token;
  do {
    const listResult = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: prefix, MaxKeys: 1000, ContinuationToken: token }));
    const objects = (listResult.Contents || []).map(o => ({ Key: o.Key }));
    if (objects.length) {
      for (let i = 0; i < objects.length; i += 1000) {
        await s3.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET, Delete: { Objects: objects.slice(i, i + 1000), Quiet: true } })).catch(() => {});
      }
    }
    token = listResult.IsTruncated ? listResult.NextContinuationToken : undefined;
  } while (token);
}

/** Read one file (serving Worker / previews). Legacy sites read the flat prefix. */
async function getFile(userId, siteSlug, filePath, deploymentId = null) {
  const base = deploymentId ? deployPrefix(userId, siteSlug, deploymentId) : legacyPrefix(userId, siteSlug);
  try {
    const result = await s3.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: `${base}${filePath}` }));
    const body = await result.Body.transformToByteArray();
    return { body: Buffer.from(body), contentType: result.ContentType || guessMimeType(filePath) };
  } catch (e) {
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

/** Resolve site info from slug (used by the serving Worker). */
async function resolveSite(slug) {
  const r = await db.query(
    `SELECT id, user_id, slug, custom_domain, status, current_deployment_id FROM user_sites WHERE slug=$1 AND status IN ('live','active','deploying','building')`,
    [slug]
  ).catch(async (e) => {
    if (e.code === '42703') { await db.query(`ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS current_deployment_id TEXT`); return await db.query(`SELECT id, user_id, slug, custom_domain, status, current_deployment_id FROM user_sites WHERE slug=$1 AND status IN ('live','active','deploying','building')`, [slug]); }
    throw e;
  });
  return r.rows[0] || null;
}

/** Guess MIME type from file extension. */
function guessMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const types = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
    '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
    '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff',
    '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.eot': 'application/vnd.ms-fontobject',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf',
    '.xml': 'application/xml', '.txt': 'text/plain', '.map': 'application/json',
    '.mjs': 'application/javascript', '.ts': 'application/typescript',
  };
  return types[ext] || 'application/octet-stream';
}

module.exports = {
  uploadSiteFiles,
  activateDeployment,
  deleteSiteFiles,
  getFile,
  resolveSite,
  guessMimeType,
  deployPrefix, legacyPrefix, previewSlug, purgePrefix,
};
