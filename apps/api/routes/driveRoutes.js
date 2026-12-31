/**
 * Drive Routes — File Manager API
 * 
 * The frontend FileManager calls /api/drive/* endpoints.
 * This provides S3-backed file operations with auth.
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const authMiddleware = require('../middleware/authMiddleware');
const { ListObjectsV2Command, PutObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, CopyObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { storageClient, BUCKETS } = require('../config/storage');

const BUCKET = BUCKETS.storage;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }
});

/**
 * GET /api/drive/health — PUBLIC R2 connectivity probe for the health-check worker.
 * No auth (monitoring): does a 1-key list against the bucket, returns 200 up / 503 down.
 * Exposes no secrets. Must stay ABOVE authMiddleware.
 */
router.get('/health', async (req, res) => {
  try {
    await storageClient.send(new ListObjectsV2Command({ Bucket: BUCKET, MaxKeys: 1 }));
    res.status(200).json({ status: 'up', service: 'r2' });
  } catch (err) {
    res.status(503).json({ status: 'down', service: 'r2', error: err.message });
  }
});

// All drive operations require authentication only (user-scoped storage, no workspace check needed)
// Storage prefix is keyed on userId from JWT — no workspace-level ownership validation required
router.use(authMiddleware);

// Use userId (from JWT sub) as the storage key — consistent and always present
function getUserStorageId(req) {
  return req.user?.sub || req.user?.id;
}

// userPath: frontend sends "/" which Express decodes from %2F
// Result: users/{userId}/files/ (trailing slash for R2 delimiter listing)
function buildPrefix(userId, userPath) {
  const base = `users/${userId}`;
  // Normalize: strip leading/trailing slashes, collapse multiples
  const normalized = String(userPath || '/').replace(/^\/+/, '').replace(/\/+$/, '').replace(/\/+/g, '/');
  return normalized ? `${base}/${normalized}/` : `${base}/`;
}

/**
 * GET /api/drive/debug
 * Tests R2 connectivity — returns config info without secrets, and attempts a list op.
 */
router.get('/debug', async (req, res) => {
  const { BUCKETS, useR2 } = require('../config/storage');
  const result = {
    useR2,
    bucket: BUCKETS.storage,
    endpoint: process.env.R2_ENDPOINT ? process.env.R2_ENDPOINT.substring(0, 30) + '...' : 'not set',
    accessKeySet: !!process.env.R2_ACCESS_KEY_ID,
    secretKeySet: !!process.env.R2_SECRET_ACCESS_KEY,
  };

  try {
    const { ListObjectsV2Command } = require('@aws-sdk/client-s3');
    const testCmd = new ListObjectsV2Command({ Bucket: BUCKETS.storage, MaxKeys: 1 });
    await storageClient.send(testCmd);
    result.r2Connected = true;
  } catch (err) {
    result.r2Connected = false;
    result.r2Error = err.message;
  }
  res.json(result);
});

/**
 * GET /api/drive/file?path=/file.txt — read ONE stored file's content.
 * The function-bindings storage.get() and the Workers R2 shim both use this.
 * Returns { name, path, size, modified, content } where content is the raw UTF-8 text
 * (or base64 for binary when ?encoding=base64). 404 when the key doesn't exist.
 */
router.get('/file', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });
    const normalized = String(req.query.path || '').replace(/^\/+/, '').replace(/\/+$/, '').replace(/\/+/g, '/');
    if (!normalized) return res.status(400).json({ error: 'path is required' });
    const key = `users/${userId}/${normalized}`;
    const r = await storageClient.send(new GetObjectCommand({ Bucket: BUCKET, Key: key })).catch(e => {
      if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
      throw e;
    });
    if (!r) return res.status(404).json({ error: 'File not found', path: normalized });
    const buf = Buffer.from(await r.Body.transformToByteArray());
    const isText = /text|json|javascript|xml|csv|yaml|html|plain/i.test(r.ContentType || '') || !r.ContentType;
    const encoding = req.query.encoding || (isText ? 'utf8' : 'base64');
    res.json({
      name: normalized.split('/').pop(),
      path: '/' + normalized,
      size: buf.length,
      modified: r.LastModified?.toISOString() || null,
      contentType: r.ContentType || null,
      encoding,
      content: encoding === 'base64' ? buf.toString('base64') : buf.toString('utf8'),
    });
  } catch (error) {
    console.error('[Drive] File read error:', error.message);
    res.status(500).json({ error: 'Failed to read file' });
  }
});

/**
 * GET /api/drive/list?path=/
 */
router.get('/list', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const userPath = req.query.path || '/';
    let prefix = buildPrefix(userId, userPath);
    if (!prefix.endsWith('/')) prefix += '/';

    const command = new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, Delimiter: '/' });
    const response = await storageClient.send(command);
    const items = [];

    // Auto-create default folders on first root access if empty
    if (userPath === '/' && !response.CommonPrefixes?.length && !response.Contents?.length) {
      const defaultFolders = ['databases', 'functions', 'pages', 'emails', 'documents'];
      for (const folder of defaultFolders) {
        const folderKey = `users/${userId}/${folder}/`;
        await storageClient.send(new PutObjectCommand({ Bucket: BUCKET, Key: folderKey, Body: '' }));
        items.push({ name: folder, path: `/${folder}`, type: 'folder', size: 0, modified: null });
      }
      return res.json({ items });
    }

    if (response.CommonPrefixes) {
      for (const cp of response.CommonPrefixes) {
        const folderPath = cp.Prefix.replace(`users/${userId}/files`, '');
        const name = folderPath.replace(/\/$/, '').split('/').pop();
        if (name) items.push({ name, path: folderPath.replace(/\/$/, ''), type: 'folder', size: 0, modified: null });
      }
    }

    // ?stats=1 (bucket cards): object count, total bytes and last change per folder. Bounded: at most 5 pages
    // (5,000 objects) per folder, and `partial` says when the numbers are a lower bound.
    if (req.query.stats === '1') {
      await Promise.all(items.filter((i) => i.type === 'folder').map(async (it) => {
        let token; let pages = 0; let count = 0; let bytes = 0; let last = null;
        const pre = buildPrefix(userId, it.path).replace(/\/?$/, '/');
        do {
          const r = await storageClient.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: pre, ContinuationToken: token }));
          for (const o of r.Contents || []) { if (o.Key.endsWith('/')) continue; count++; bytes += o.Size || 0; if (!last || o.LastModified > last) last = o.LastModified; }
          token = r.IsTruncated ? r.NextContinuationToken : undefined; pages++;
        } while (token && pages < 5);
        Object.assign(it, { size: bytes, objects: count, modified: last ? last.toISOString() : null, partial: !!token });
      })).catch(() => {});
    }

    if (response.Contents) {
      for (const obj of response.Contents) {
        if (obj.Key === prefix || obj.Key.endsWith('/')) continue;
        const filePath = obj.Key.replace(`users/${userId}/files`, '');
        const name = filePath.split('/').pop();
        if (name) items.push({ name, path: filePath, type: 'file', size: obj.Size || 0, modified: obj.LastModified?.toISOString() || null });
      }
    }

    res.json({ items });
  } catch (error) {
    console.error('[Drive] List error:', error.message, { userId: getUserStorageId(req), path: req.query.path, stack: error.stack?.split('\n')[1] });
    res.status(500).json({ error: 'Failed to list files', detail: error.message });
  }
});

/**
 * POST /api/drive/upload
 */
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });
    if (!req.file) return res.status(400).json({ error: 'No file provided' });

    const destPath = req.body.path || '/';
    const fileName = req.file.originalname;
    let key = buildPrefix(userId, destPath);
    if (!key.endsWith('/')) key += '/';
    key += fileName;

    await storageClient.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }));

    res.json({
      success: true,
      file: { name: fileName, path: `${destPath === '/' ? '' : destPath}/${fileName}`.replace(/\/+$/g, ''), type: 'file', size: req.file.size, modified: new Date().toISOString() }
    });
  } catch (error) {
    console.error('[Drive] Upload error:', error.message);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

/**
 * POST /api/drive/upload-json — JSON upload for MCP/CLI/agents (multipart is awkward
 * from a tool call). Body: { path: "/folder", name: "file.txt", content: "<base64>", contentType? }
 */
router.post('/upload-json', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });
    const { path: destPath = '/', name, content, contentType } = req.body || {};
    if (!name || !content) return res.status(400).json({ error: 'name and content (base64) required' });
    const buf = Buffer.from(content, 'base64');
    let key = buildPrefix(userId, destPath);
    if (!key.endsWith('/')) key += '/';
    key += name;
    await storageClient.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: buf, ContentType: contentType || 'application/octet-stream' }));
    res.json({
      success: true,
      file: { name, path: `${destPath === '/' ? '' : destPath}/${name}`.replace(/\/+\//g, '/'), type: 'file', size: buf.length, modified: new Date().toISOString() }
    });
  } catch (error) {
    console.error('[Drive] JSON upload error:', error.message);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

/**
 * POST /api/drive/mkdir
 * Body: { path: "/new-folder" } OR { name: "folder", path: "/parent/" }
 */
router.post('/mkdir', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    // Support both formats: { path: "/full/path" } or { name: "folder", path: "/parent/" }
    let folderPath;
    if (req.body.name) {
      const parent = (req.body.path || '/').replace(/\/+$/, '');
      folderPath = `${parent}/${req.body.name}`;
    } else {
      folderPath = req.body.path;
    }
    if (!folderPath) return res.status(400).json({ error: 'Path or name required' });

    let key = buildPrefix(userId, folderPath);
    if (!key.endsWith('/')) key += '/';

    await storageClient.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: '', ContentType: 'application/x-directory' }));

    const name = folderPath.replace(/^\/+/, '').replace(/\/+$/, '').split('/').pop();
    res.json({ success: true, folder: { name, path: folderPath, type: 'folder', size: 0, modified: new Date().toISOString() } });
  } catch (error) {
    console.error('[Drive] Mkdir error:', error.message);
    res.status(500).json({ error: 'Failed to create folder' });
  }
});

/**
 * DELETE /api/drive/delete?path=/file.txt
 * Also accepts body: { path: "/file.txt" }
 */
router.delete('/delete', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const filePath = req.query.path || req.body?.path;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const key = buildPrefix(userId, filePath);
    await storageClient.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    res.json({ success: true });
  } catch (error) {
    console.error('[Drive] Delete error:', error.message);
    res.status(500).json({ error: 'Failed to delete' });
  }
});

/**
 * DELETE /api/drive/delete-folder
 * Recursively delete a folder/bucket and ALL its contents.
 * Body: { path: "/bucket-name" } OR ?path=/bucket-name
 */
router.delete('/delete-folder', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const folderPath = req.query.path || req.body?.path;
    if (!folderPath || folderPath === '/' || folderPath.trim() === '') {
      return res.status(400).json({ error: 'A non-root folder path is required' });
    }

    // Prefix for every key under this folder/bucket (trailing slash from buildPrefix).
    const prefix = buildPrefix(userId, folderPath);

    let deleted = 0;
    let continuationToken;
    do {
      const list = await storageClient.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: continuationToken }));
      const keys = (list.Contents || []).map(o => ({ Key: o.Key }));
      for (let i = 0; i < keys.length; i += 1000) {
        const batch = keys.slice(i, i + 1000);
        if (batch.length) {
          await storageClient.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: batch, Quiet: true } }));
          deleted += batch.length;
        }
      }
      continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
    } while (continuationToken);

    res.json({ success: true, deleted });
  } catch (error) {
    console.error('[Drive] Delete-folder error:', error.message);
    res.status(500).json({ error: 'Failed to delete folder' });
  }
});

/**
 * PUT /api/drive/rename
 * Body: { oldPath, newPath }
 */
router.put('/rename', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const { oldPath, newPath } = req.body;
    if (!oldPath || !newPath) return res.status(400).json({ error: 'oldPath and newPath required' });

    const sourceKey = buildPrefix(userId, oldPath);
    const destKey = buildPrefix(userId, newPath);

    await storageClient.send(new CopyObjectCommand({ Bucket: BUCKET, CopySource: `${BUCKET}/${sourceKey}`, Key: destKey }));
    await storageClient.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: sourceKey }));

    res.json({ success: true, file: { name: newPath.split('/').pop(), path: newPath, type: 'file', size: 0, modified: new Date().toISOString() } });
  } catch (error) {
    console.error('[Drive] Rename error:', error.message);
    res.status(500).json({ error: 'Failed to rename' });
  }
});

/**
 * GET /api/drive/download?path=/file.txt
 */
router.get('/download', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Path required' });

    const key = buildPrefix(userId, filePath);
    const url = await getSignedUrl(storageClient, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 300 });
    res.json({ success: true, url, expiresIn: 300 });
  } catch (error) {
    console.error('[Drive] Download error:', error.message);
    res.status(500).json({ error: 'Failed to generate download URL' });
  }
});

/**
 * GET /api/drive/usage
 * Returns storage used by this user
 */
router.get('/usage', async (req, res) => {
  try {
    const userId = getUserStorageId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const prefix = `users/${userId}/files/`;
    let totalBytes = 0;
    let continuationToken;

    do {
      const command = new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: continuationToken });
      const response = await storageClient.send(command);
      if (response.Contents) {
        for (const obj of response.Contents) totalBytes += obj.Size || 0;
      }
      continuationToken = response.NextContinuationToken;
    } while (continuationToken);

    res.json({ used: totalBytes, totalBytes, limit: 1 * 1024 * 1024 * 1024 }); // 1GB free plan default
  } catch (error) {
    console.error('[Drive] Usage error:', error.message);
    res.json({ used: 0, totalBytes: 0, limit: 1 * 1024 * 1024 * 1024 });
  }
});

module.exports = router;
