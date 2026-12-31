/**
 * Media Proxy — serves CMS media library files stored in R2 (cms-media/ prefix).
 *
 * GET /api/media/file/:key — streams the R2 object (public, cached), so an
 * <img src="/api/media/file/..."> works without a public bucket. Mirrors avatarProxy.
 * Only cms-media/ keys are allowed.
 */
const express = require('express');
const router = express.Router();
const { GetObjectCommand } = require('@aws-sdk/client-s3');
const { storageClient, BUCKETS } = require('../config/storage');

router.get('/:key(*)', async (req, res) => {
  try {
    const key = decodeURIComponent(req.params.key);
    if (!key.startsWith('cms-media/')) return res.status(403).json({ error: 'Forbidden' });

    const response = await storageClient.send(new GetObjectCommand({ Bucket: BUCKETS.storage, Key: key }));
    res.set('Content-Type', response.ContentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=86400'); // 24h — library assets change rarely
    if (response.ETag) res.set('ETag', response.ETag);
    response.Body.pipe(res);
  } catch (error) {
    if (error.name === 'NoSuchKey') return res.status(404).json({ error: 'Media not found' });
    res.status(500).json({ error: 'Failed to load media' });
  }
});

module.exports = router;
