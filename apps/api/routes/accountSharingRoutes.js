/**
 * Account Sharing Routes — /api/account/invites
 *
 * Lets a user invite others to access their account with defined permissions.
 * Invited users can switch between their own and shared accounts from the sidebar.
 *
 * Tables: account_invites, account_shared_access
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const crypto = require('crypto');
const { requireAuth } = require('../middleware/auth');
const { resolveSharedAccess, servicesFromLegacy } = require('../middleware/sharedAccess');

// Ensure tables exist
db.query(`
  CREATE TABLE IF NOT EXISTS account_invites (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    owner_id    TEXT NOT NULL,
    invitee_email TEXT NOT NULL,
    token       TEXT NOT NULL UNIQUE,
    -- access controls
    can_use_apps     BOOLEAN DEFAULT false,
    can_use_compute  BOOLEAN DEFAULT false,
    can_access_files BOOLEAN DEFAULT false,
    file_access      TEXT DEFAULT 'view',  -- 'view' | 'write'
    -- state
    status      TEXT DEFAULT 'pending',  -- 'pending' | 'accepted' | 'revoked'
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    accepted_at TIMESTAMPTZ,
    expires_at  TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
  );
  CREATE TABLE IF NOT EXISTS account_shared_access (
    id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    owner_id     TEXT NOT NULL,
    invitee_id   TEXT NOT NULL,
    invite_id    TEXT REFERENCES account_invites(id) ON DELETE CASCADE,
    can_use_apps     BOOLEAN DEFAULT false,
    can_use_compute  BOOLEAN DEFAULT false,
    can_access_files BOOLEAN DEFAULT false,
    file_access      TEXT DEFAULT 'view',
    status       TEXT DEFAULT 'active',
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(owner_id, invitee_id)
  );
`).catch(() => {});

// Per-service permissions (the legacy 3 booleans remain for back-compat).
db.query(`ALTER TABLE account_invites ADD COLUMN IF NOT EXISTS services JSONB DEFAULT '[]'::jsonb`).catch(() => {});
db.query(`ALTER TABLE account_shared_access ADD COLUMN IF NOT EXISTS services JSONB DEFAULT '[]'::jsonb`).catch(() => {});

// GET /api/account/invites — list outgoing invites and accepted shared users
router.get('/invites', requireAuth, async (req, res) => {
  const userId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  const [invites, shared] = await Promise.all([
    db.query(`SELECT * FROM account_invites WHERE owner_id=$1 ORDER BY created_at DESC`, [userId]),
    db.query(
      `SELECT sa.*, u.email AS invitee_email_resolved, u.username, u.full_name
       FROM account_shared_access sa
       LEFT JOIN users u ON u.id::text = sa.invitee_id
       WHERE sa.owner_id=$1 AND sa.status='active'`, [userId]
    ),
  ]);
  res.json({ invites: invites.rows, shared: shared.rows });
});

// GET /api/account/shared-with-me — accounts this user has been invited to
router.get('/shared-with-me', requireAuth, async (req, res) => {
  const userId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  const result = await db.query(
    `SELECT sa.*, u.email AS owner_email, u.username AS owner_username, u.full_name AS owner_name, u.avatar_url AS owner_avatar
     FROM account_shared_access sa
     JOIN users u ON u.id::text = sa.owner_id
     WHERE sa.invitee_id=$1 AND sa.status='active'
     ORDER BY sa.created_at DESC`,
    [userId]
  );
  res.json({ accounts: result.rows });
});

// POST /api/account/invites — send an email invite
router.post('/invites', requireAuth, async (req, res) => {
  const userId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  const { email, can_use_apps = false, can_use_compute = false, can_access_files = false, file_access = 'view', services } = req.body;
  const granted = Array.isArray(services) && services.length ? services : servicesFromLegacy({ can_use_apps, can_use_compute, can_access_files });

  if (!email?.trim()) return res.status(400).json({ error: 'Email is required' });

  // Check already invited
  const existing = await db.query(
    `SELECT id FROM account_invites WHERE owner_id=$1 AND invitee_email=$2 AND status='pending' AND expires_at > NOW()`,
    [userId, email.trim().toLowerCase()]
  );
  if (existing.rows[0]) return res.status(409).json({ error: 'Invite already sent to this email' });

  const token = crypto.randomBytes(32).toString('hex');
  const invite = await db.query(
    `INSERT INTO account_invites (owner_id, invitee_email, token, can_use_apps, can_use_compute, can_access_files, file_access, services)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [userId, email.trim().toLowerCase(), token, can_use_apps, can_use_compute, can_access_files, file_access, JSON.stringify(granted)]
  );

  // Send invite email (non-blocking — fail silently if email service unavailable)
  try {
    const emailService = require('../services/emailServiceFactory');
    const ownerResult = await db.query('SELECT username, email FROM users WHERE id=$1', [userId]);
    const owner = ownerResult.rows[0];
    const inviteUrl = `${process.env.FRONTEND_URL || 'https://dash.genofx.com'}/invite?token=${token}`;

    await emailService.sendEmail({
      to: email.trim(),
      subject: `${owner?.username || 'Someone'} invited you to access their GenofX account`,
      html: `
        <p>Hello,</p>
        <p><strong>${owner?.username || 'A GenofX user'}</strong> has invited you to access their GenofX account.</p>
        <p><strong>Access granted:</strong>
          ${can_use_apps ? ' Apps,' : ''}
          ${can_use_compute ? ' Compute,' : ''}
          ${can_access_files ? ` Files (${file_access})` : ''}
        </p>
        <p><a href="${inviteUrl}" style="background:#6E1AF4;color:white;padding:10px 20px;border-radius:8px;text-decoration:none;">Accept Invitation</a></p>
        <p style="color:#999;font-size:12px">This invite expires in 7 days. If you don't have a GenofX account, you'll be prompted to create one.</p>
      `,
    });
  } catch { /* email failure is non-fatal */ }

  res.status(201).json({ invite: invite.rows[0] });
});

// POST /api/account/invites/accept?token=xxx — accept an invite (called after login)
router.post('/invites/accept', requireAuth, async (req, res) => {
  const inviteeId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Token required' });

  const invite = await db.query(
    `SELECT * FROM account_invites WHERE token=$1 AND status='pending' AND expires_at > NOW()`, [token]
  );
  if (!invite.rows[0]) return res.status(404).json({ error: 'Invite not found or expired' });

  const inv = invite.rows[0];
  const granted = Array.isArray(inv.services) && inv.services.length ? inv.services : servicesFromLegacy(inv);

  // Create shared access record
  await db.query(
    `INSERT INTO account_shared_access (owner_id, invitee_id, invite_id, can_use_apps, can_use_compute, can_access_files, file_access, services)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (owner_id, invitee_id) DO UPDATE SET
       can_use_apps=EXCLUDED.can_use_apps, can_use_compute=EXCLUDED.can_use_compute,
       can_access_files=EXCLUDED.can_access_files, file_access=EXCLUDED.file_access, services=EXCLUDED.services, status='active'`,
    [inv.owner_id, inviteeId, inv.id, inv.can_use_apps, inv.can_use_compute, inv.can_access_files, inv.file_access, JSON.stringify(granted)]
  );

  await db.query(
    `UPDATE account_invites SET status='accepted', accepted_at=NOW() WHERE id=$1`, [inv.id]
  );

  res.json({ success: true, ownerId: inv.owner_id });
});

// DELETE /api/account/invites/:id — revoke an invite or shared access
router.delete('/invites/:id', requireAuth, async (req, res) => {
  const userId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  await db.query(`UPDATE account_invites SET status='revoked' WHERE id=$1 AND owner_id=$2`, [req.params.id, userId]);
  await db.query(`UPDATE account_shared_access SET status='revoked' WHERE invite_id=$1`, [req.params.id]);
  res.json({ success: true });
});

// DELETE /api/account/shared-with-me/:ownerId — leave a shared account
router.delete('/shared-with-me/:ownerId', requireAuth, async (req, res) => {
  const userId = (req.realUser && (req.realUser.sub || req.realUser.id)) || req.user.sub || req.user.id;
  await db.query(
    `UPDATE account_shared_access SET status='revoked' WHERE owner_id=$1 AND invitee_id=$2`,
    [req.params.ownerId, userId]
  );
  res.json({ success: true });
});

module.exports = router;
