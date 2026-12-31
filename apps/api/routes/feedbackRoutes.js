/**
 * Feedback Routes — POST /api/feedback
 * Saves user feedback to the feedbacks table (viewable in Directus CMS).
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');

// Ensure table exists — idempotent
db.query(`
  CREATE TABLE IF NOT EXISTS feedbacks (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id     TEXT,
    email       TEXT,
    username    TEXT,
    text        TEXT NOT NULL,
    path        TEXT,
    user_agent  TEXT,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).catch(() => {});

/**
 * POST /api/feedback
 * Body: { text, path }
 * Auth optional — anonymous feedback accepted too.
 */
router.post('/', async (req, res) => {
  try {
    const { text, path } = req.body;
    if (!text?.trim()) return res.status(400).json({ error: 'Feedback text is required' });

    // Extract user info from JWT if present
    const authHeader = req.headers.authorization;
    let userId = null, email = null, username = null;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const jwt = require('jsonwebtoken');
        const secret = process.env.JWT_SECRET || process.env.SESSION_SECRET;
        if (secret) {
          const decoded = jwt.verify(authHeader.slice(7), secret);
          userId   = decoded.sub   || decoded.id || null;
          email    = decoded.email || null;
          username = decoded.username || decoded.preferred_username || null;
        }
      } catch { /* anonymous — proceed */ }
    }

    await db.query(
      `INSERT INTO feedbacks (user_id, email, username, text, path, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, email, username, text.trim().slice(0, 2000), path || null, req.headers['user-agent']?.slice(0, 300) || null]
    );

    res.json({ success: true });
  } catch (err) {
    console.error('[Feedback] Error:', err.message);
    res.status(500).json({ error: 'Failed to save feedback' });
  }
});

module.exports = router;
