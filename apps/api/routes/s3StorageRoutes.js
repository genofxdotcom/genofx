/**
 * S3-Compatible Storage Routes
 *
 * Mounted at /share/* (or Host: share.genofx.com)
 *
 * GET   /{bucket}/?list-type=2&prefix=...  → XML ListBucketResult
 * GET   /{bucket}/{objectKey}               → raw object
 * HEAD  /{bucket}/{objectKey}               → headers only
 * PUT   /{bucket}/{objectKey}               → store object
 * DELETE/{bucket}/{objectKey}               → remove object
 * GET   /                                   → XML ListAllMyBucketsResult
 */

const express = require('express');
const router = express.Router();
const s3 = require('../services/s3CompatibleService');

// Raw body for PUT
router.use(express.raw({ limit: '100mb', type: () => true }));

// Authentication middleware
async function auth(req, res, next) {
  let auth = null;

  const simpleKey = req.headers['x-genofx-api-key'];
  if (simpleKey) {
    auth = await s3.authSimple(simpleKey);
  }

  const authorization = req.headers['authorization'];
  if (!auth && authorization && authorization.startsWith('AWS4-HMAC-SHA256')) {
    auth = await s3.authAws4(authorization, req);
  }

  if (!auth) {
    return res.status(403)
      .type('application/xml')
      .send(s3.xmlResponse('error', { code: 'AccessDenied', message: 'Invalid or missing authentication' }));
  }

  req.s3Auth = auth;
  next();
}

// ─── List Buckets ─────────────────────────────────────────────────
router.get('/', auth, async (req, res) => {
  try {
    const buckets = await s3.listObjects(req.s3Auth, '');
    res.type('application/xml').send(s3.xmlResponse('list-buckets', {
      userId: req.s3Auth.userId,
      buckets: [], // TODO: list user collections as buckets
    }));
  } catch (e) {
    res.status(500).type('application/xml').send(s3.xmlResponse('error', { code: 'InternalError', message: e.message }));
  }
});

// ─── List Objects or Get Object ───────────────────────────────────
router.get('/:bucket/*', auth, async (req, res) => {
  try {
    const bucketId = req.params.bucket;
    const objectKey = req.params[0] || '';

    // Check bucket ownership
    const auth = await s3.resolveBucket(req.s3Auth, bucketId);
    if (!auth) {
      return res.status(404).type('application/xml').send(
        s3.xmlResponse('error', { code: 'NoSuchBucket', message: 'Bucket not found' })
      );
    }

    // List objects request: bucket/?list-type=2&prefix=...
    if (req.query['list-type'] === '2' || req.query['list-type'] === '1') {
      const result = await s3.listObjects(auth, bucketId, req.query.prefix || '', parseInt(req.query['max-keys']) || 1000);
      return res.type('application/xml').send(s3.xmlResponse('list-objects', result));
    }

    // Get object
    if (!objectKey) {
      return res.status(400).type('application/xml').send(
        s3.xmlResponse('error', { code: 'InvalidRequest', message: 'Object key required' })
      );
    }

    const obj = await s3.getObject(auth, bucketId, objectKey);
    res.set('Content-Type', obj.contentType);
    res.set('Content-Length', obj.contentLength);
    res.set('ETag', obj.etag);
    res.set('Last-Modified', obj.lastModified.toUTCString());
    res.send(obj.body);
  } catch (e) {
    if (e.code === 'NoSuchKey') {
      return res.status(404).type('application/xml').send(
        s3.xmlResponse('error', { code: 'NoSuchKey', message: 'Object not found' })
      );
    }
    res.status(500).type('application/xml').send(s3.xmlResponse('error', { code: 'InternalError', message: e.message }));
  }
});

// ─── HEAD Object ──────────────────────────────────────────────────
router.head('/:bucket/*', auth, async (req, res) => {
  try {
    const bucketId = req.params.bucket;
    const objectKey = req.params[0];
    const auth = await s3.resolveBucket(req.s3Auth, bucketId);
    if (!auth) return res.status(404).end();

    const obj = await s3.headObject(auth, bucketId, objectKey);
    res.set('Content-Type', obj.contentType);
    res.set('Content-Length', obj.contentLength);
    res.set('ETag', obj.etag);
    res.set('Last-Modified', obj.lastModified.toUTCString());
    res.status(200).end();
  } catch (e) {
    res.status(404).end();
  }
});

// ─── PUT Object ───────────────────────────────────────────────────
router.put('/:bucket/*', auth, async (req, res) => {
  try {
    const bucketId = req.params.bucket;
    const objectKey = req.params[0];
    const auth = await s3.resolveBucket(req.s3Auth, bucketId);
    if (!auth) {
      return res.status(404).type('application/xml').send(
        s3.xmlResponse('error', { code: 'NoSuchBucket', message: 'Bucket not found' })
      );
    }

    const result = await s3.putObject(auth, bucketId, objectKey, req.body, req.headers['content-type']);
    res.set('ETag', result.etag);
    res.status(200).type('application/xml').send(
      `<CopyObjectResult><ETag>${result.etag}</ETag></CopyObjectResult>`
    );
  } catch (e) {
    res.status(500).type('application/xml').send(
      s3.xmlResponse('error', { code: 'InternalError', message: e.message })
    );
  }
});

// ─── DELETE Object ────────────────────────────────────────────────
router.delete('/:bucket/*', auth, async (req, res) => {
  try {
    const bucketId = req.params.bucket;
    const objectKey = req.params[0];
    const auth = await s3.resolveBucket(req.s3Auth, bucketId);
    if (!auth) {
      return res.status(404).type('application/xml').send(
        s3.xmlResponse('error', { code: 'NoSuchBucket', message: 'Bucket not found' })
      );
    }

    await s3.deleteObject(auth, bucketId, objectKey);
    res.status(204).end();
  } catch (e) {
    res.status(500).type('application/xml').send(
      s3.xmlResponse('error', { code: 'InternalError', message: e.message })
    );
  }
});

module.exports = router;
