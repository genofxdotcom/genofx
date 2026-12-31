const { sendError } = require('../utils/sendError');
/**
 * Bucket API Key Management — Frontend endpoints
 *
 * GET  /api/storage/buckets/:bucket/api-keys       → list keys
 * POST /api/storage/buckets/:bucket/api-keys       → generate key (body: scopes[])
 * DELETE /api/storage/buckets/:bucket/api-keys/:id → revoke key
 */

const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const s3 = require('../services/s3CompatibleService');

router.get('/buckets/:bucket/api-keys', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const keys = await s3.listApiKeys(userId, req.params.bucket);
    res.json({ keys });
  } catch (e) {
    sendError(res, e, 'bucketApiKeyRoutes');
  }
});

router.post('/buckets/:bucket/api-keys', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const { scopes = ['read', 'write'] } = req.body;
    const key = await s3.generateApiKey(userId, req.params.bucket, scopes);
    res.status(201).json(key);
  } catch (e) {
    sendError(res, e, 'bucketApiKeyRoutes');
  }
});

router.delete('/buckets/:bucket/api-keys/:id', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    await s3.revokeApiKey(userId, req.params.id);
    res.json({ revoked: true });
  } catch (e) {
    sendError(res, e, 'bucketApiKeyRoutes');
  }
});

module.exports = router;
