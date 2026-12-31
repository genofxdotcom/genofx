/**
 * Avatar Proxy — serves user avatars stored in S3 (genofx-userdata bucket)
 * 
 * GET /api/avatar/:key — streams S3 object to client with caching
 * 
 * This avoids needing public-read on S3 bucket.
 */
const express = require('express');
const router = express.Router();
const { GetObjectCommand } = require('@aws-sdk/client-s3');
const { storageClient, BUCKETS } = require('../config/storage');

const BUCKET = BUCKETS.storage;

router.get('/:key(*)', async (req, res) => {
  try {
    const key = decodeURIComponent(req.params.key);
    
    // Only allow avatar/workspace-avatar keys
    if (!key.startsWith('avatars/') && !key.startsWith('workspace-avatars/')) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
    const response = await storageClient.send(command);

    // Set cache headers (avatars change infrequently)
    res.set('Content-Type', response.ContentType || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400'); // 24h
    res.set('ETag', response.ETag);

    // Stream the body
    response.Body.pipe(res);
  } catch (error) {
    if (error.name === 'NoSuchKey') {
      return res.status(404).json({ error: 'Avatar not found' });
    }
    console.error('[AvatarProxy] Error:', error.message);
    res.status(500).json({ error: 'Failed to load avatar' });
  }
});

module.exports = router;
