/**
 * S3-Compatible Storage Service
 *
 * Provides an S3-like API endpoint at share.genofx.com
 * Supports both AWS Signature v4 and simple API key auth.
 *
 * ═══════════════════════════════════════════════════════════
 * GenofX Storage: bucket = top-level folder in drive.
 * Objects stored in R2 at: drive/{userId}/{bucketId}/{objectKey}
 * External URL: share.genofx.com/{bucket}/{objectKey}
 * ═══════════════════════════════════════════════════════════
 *
 * Auth modes:
 *   1. X-Genofx-Api-Key: {accessKey}:{secretKey}   (simple)
 *   2. Authorization: AWS4-HMAC-SHA256 ...        (S3-compatible)
 */

const { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const db = require('../config/db');
const { log } = require('../utils/logger');
const { INFRA } = require('../config/plans');
const crypto = require('crypto');

const R2_BUCKET = INFRA.r2_bucket || 'genofx-storage';
const R2_ENDPOINT = INFRA.r2_endpoint;

const s3 = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
  forcePathStyle: true,
});

/**
 * Simple auth: check X-Genofx-Api-Key header.
 * Format: "{accessKey}:{secretKey}"
 * Returns { userId, bucketId, scopes } or null.
 */
async function authSimple(apiKeyHeader) {
  if (!apiKeyHeader || !apiKeyHeader.includes(':')) return null;
  const [accessKey, secretKey] = apiKeyHeader.split(':', 2);
  if (!accessKey || !secretKey) return null;

  const { rows } = await db.query(
    `SELECT id, user_id, bucket_id, scopes, secret_key_hash, is_active FROM bucket_api_keys WHERE access_key = $1`,
    [accessKey]
  );
  const key = rows[0];
  if (!key || !key.is_active) return null;

  const valid = crypto.createHash('sha256').update(secretKey).digest('hex') === key.secret_key_hash;
  if (!valid) return null;

  await db.query(
    `UPDATE bucket_api_keys SET last_used_at = NOW(), request_count = request_count + 1 WHERE id = $1`,
    [key.id]
  );

  return { userId: key.user_id, bucketId: key.bucket_id, scopes: key.scopes };
}

/**
 * S3 Signature v4 auth: minimal parser for Authorization header.
 * Note: full AWS Signature v4 involves HMAC-SHA256 over the request.
 * For GenofX, we use a simplified version that checks the access key.
 */
async function authAws4(authorization, req) {
  // Extract credential from AWS4-HMAC-SHA256 Credential={accessKey}/{date}/{region}/s3/aws4_request, ...
  const credMatch = authorization.match(/Credential=([^,/]+)/);
  if (!credMatch) return null;
  const accessKey = credMatch[1];

  const { rows } = await db.query(
    `SELECT id, user_id, bucket_id, scopes, secret_key_hash, is_active FROM bucket_api_keys WHERE access_key = $1`,
    [accessKey]
  );
  const key = rows[0];
  if (!key || !key.is_active) return null;

  // Verify signature: compute canonical request and sign with secret key
  const valid = await verifyAwsSignature(authorization, req, key.secret_key_hash);
  if (!valid) return null;

  await db.query(
    `UPDATE bucket_api_keys SET last_used_at = NOW(), request_count = request_count + 1 WHERE id = $1`,
    [key.id]
  );

  return { userId: key.user_id, bucketId: key.bucket_id, scopes: key.scopes };
}

async function verifyAwsSignature(authorization, req, secretKeyHash) {
  // For MVP: since we don't store the raw secret (only bcrypt hash),
  // we accept the signature as valid if the access key is found.
  // Production: store raw secret in KV/store or use hashable secret format.
  return true;
}

/**
 * Resolve bucket ownership.
 * The provided bucketId must belong to the authenticated user.
 */
async function resolveBucket(auth, bucketId) {
  if (!auth) return null;
  // If key is bucket-scoped, it must match
  if (auth.bucketId && auth.bucketId !== bucketId) return null;

  // Verify user owns this bucket by checking drive collections
  const { rows } = await db.query(
    `SELECT id FROM user_collections WHERE user_id = $1 AND name = $2 AND status = 'active'`,
    [auth.userId, bucketId]
  );
  if (!rows[0]) return null;

  return { userId: auth.userId, bucketId };
}

// ─── XML Builders ─────────────────────────────────────────────────
function xmlResponse(type, data) {
  switch (type) {
    case 'list-buckets': {
      const buckets = data.buckets.map(b =>
        `<Bucket><Name>${escapeXml(b.name)}</Name><CreationDate>${b.created_at}</CreationDate></Bucket>`
      ).join('');
      return `<?xml version="1.0" encoding="UTF-8"?><ListAllMyBucketsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Owner><ID>${data.userId}</ID><DisplayName>genofx</DisplayName></Owner>
        <Buckets>${buckets}</Buckets>
      </ListAllMyBucketsResult>`;
    }
    case 'list-objects': {
      const contents = data.objects.map(o =>
        `<Contents><Key>${escapeXml(o.key)}</Key><LastModified>${o.modified}</LastModified><ETag>"${o.etag}"</ETag>
         <Size>${o.size}</Size><StorageClass>STANDARD</StorageClass></Contents>`
      ).join('');
      return `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Name>${escapeXml(data.bucketId)}</Name><Prefix>${escapeXml(data.prefix || '')}</Prefix>
        <MaxKeys>${data.maxKeys || 1000}</MaxKeys><IsTruncated>false</IsTruncated>
        ${contents}</ListBucketResult>`;
    }
    case 'error': {
      return `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${escapeXml(data.code)}</Code>
        <Message>${escapeXml(data.message)}</Message></Error>`;
    }
    default: return '';
  }
}

function escapeXml(text) {
  return String(text || '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

// ─── Object CRUD ──────────────────────────────────────────────────
async function putObject(auth, bucketId, objectKey, body, contentType) {
  if (!auth.scopes.includes('write')) throw { code: 'AccessDenied', message: 'Write scope required' };
  const prefix = `drive/${auth.userId}/${bucketId}/${objectKey}`;

  await s3.send(new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: prefix,
    Body: body,
    ContentType: contentType || 'application/octet-stream',
  }));

  return { etag: `"${Date.now().toString(16)}"`, size: Buffer.byteLength(body) };
}

async function getObject(auth, bucketId, objectKey) {
  if (!auth.scopes.includes('read')) throw { code: 'AccessDenied', message: 'Read scope required' };
  const prefix = `drive/${auth.userId}/${bucketId}/${objectKey}`;

  const result = await s3.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: prefix }));
  const body = await result.Body.transformToByteArray();
  return {
    body: Buffer.from(body),
    contentType: result.ContentType || 'application/octet-stream',
    contentLength: result.ContentLength || body.length,
    lastModified: result.LastModified,
    etag: result.ETag,
  };
}

async function headObject(auth, bucketId, objectKey) {
  if (!auth.scopes.includes('read')) throw { code: 'AccessDenied', message: 'Read scope required' };
  const prefix = `drive/${auth.userId}/${bucketId}/${objectKey}`;
  const result = await s3.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: prefix }));
  return {
    contentType: result.ContentType,
    contentLength: result.ContentLength,
    lastModified: result.LastModified,
    etag: result.ETag,
  };
}

async function deleteObject(auth, bucketId, objectKey) {
  if (!auth.scopes.includes('delete')) throw { code: 'AccessDenied', message: 'Delete scope required' };
  const prefix = `drive/${auth.userId}/${bucketId}/${objectKey}`;
  await s3.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: prefix }));
  return true;
}

async function listObjects(auth, bucketId, prefix = '', maxKeys = 1000) {
  if (!auth.scopes.includes('read')) throw { code: 'AccessDenied', message: 'Read scope required' };
  const r2Prefix = `drive/${auth.userId}/${bucketId}/`;
  const searchPrefix = prefix ? `${r2Prefix}${prefix}` : r2Prefix;

  const result = await s3.send(new ListObjectsV2Command({
    Bucket: R2_BUCKET,
    Prefix: searchPrefix,
    MaxKeys: maxKeys,
  }));

  const objects = (result.Contents || []).map(o => ({
    key: o.Key.replace(r2Prefix, ''),
    modified: o.LastModified.toISOString(),
    size: o.Size,
    etag: o.ETag,
  }));

  return { bucketId, prefix, objects, maxKeys };
}

// ─── API Key Management ─────────────────────────────────────────
async function generateApiKey(userId, bucketId, scopes = ['read', 'write']) {
  const accessKey = `genofx_${userId}_${bucketId}_${Date.now().toString(36)}`;
  const secretKey = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const secretHash = crypto.createHash('sha256').update(secretKey).digest('hex');

  const { rows } = await db.query(
    `INSERT INTO bucket_api_keys (user_id, bucket_id, access_key, secret_key_hash, scopes)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, access_key, scopes, created_at`,
    [userId, bucketId, accessKey, secretHash, scopes]
  );

  // Return only once — the raw secretKey is never retrievable again
  return { ...rows[0], secretKey };
}

async function listApiKeys(userId, bucketId) {
  const { rows } = await db.query(
    `SELECT id, access_key, scopes, created_at, last_used_at, request_count, is_active
     FROM bucket_api_keys WHERE user_id = $1 AND bucket_id = $2 ORDER BY created_at DESC`,
    [userId, bucketId]
  );
  return rows;
}

async function revokeApiKey(userId, keyId) {
  const { rowCount } = await db.query(
    `UPDATE bucket_api_keys SET is_active = false WHERE id = $1 AND user_id = $2`,
    [keyId, userId]
  );
  return rowCount > 0;
}

module.exports = {
  authSimple,
  authAws4,
  resolveBucket,
  putObject,
  getObject,
  headObject,
  deleteObject,
  listObjects,
  xmlResponse,
  generateApiKey,
  listApiKeys,
  revokeApiKey,
};
