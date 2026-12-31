/**
 * Share Service — RDS-backed (replaces DynamoDB)
 */
const { query } = require('../config/db');
const crypto = require('crypto');

function generateShortCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return code;
}

class ShareService {
  async createShare({ workspaceId, userId, resourceType, resourceId, settings = {}, metadata = {} }) {
    let shortCode;
    // Ensure unique short code
    for (let attempt = 0; attempt < 5; attempt++) {
      shortCode = generateShortCode();
      const exists = await query('SELECT 1 FROM shares WHERE short_code = $1', [shortCode]);
      if (!exists.rows.length) break;
    }
    const passwordHash = settings.password
      ? crypto.createHash('sha256').update(settings.password).digest('hex')
      : null;
    const result = await query(
      `INSERT INTO shares (workspace_id, user_id, resource_type, resource_id, short_code,
         password_hash, max_views, expires_at, settings, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [workspaceId, userId, resourceType, resourceId, shortCode,
       passwordHash, settings.maxViews || null,
       settings.expiresAt ? new Date(settings.expiresAt) : null,
       JSON.stringify(settings), JSON.stringify(metadata)]
    );
    return result.rows[0];
  }

  async getShare(identifier) {
    const result = await query(
      'SELECT * FROM shares WHERE short_code = $1 OR id::text = $1',
      [identifier]
    );
    return result.rows[0] || null;
  }

  async updateShare(shareId, updates) {
    const sets = ['updated_at = NOW()'];
    const vals = [shareId];
    let i = 2;
    if (updates.settings !== undefined) { sets.push(`settings = $${i++}`); vals.push(JSON.stringify(updates.settings)); }
    if (updates.status !== undefined)   { sets.push(`status = $${i++}`);   vals.push(updates.status); }
    if (updates.expires_at !== undefined) { sets.push(`expires_at = $${i++}`); vals.push(updates.expires_at); }
    const result = await query(
      `UPDATE shares SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals
    );
    return result.rows[0];
  }

  async deleteShare(shareId) {
    await query("UPDATE shares SET status = 'deleted', updated_at = NOW() WHERE id = $1", [shareId]);
    return true;
  }

  async listShares({ workspaceId, userId, resourceType } = {}) {
    let sql = "SELECT * FROM shares WHERE status != 'deleted'";
    const vals = [];
    let i = 1;
    if (workspaceId) { sql += ` AND workspace_id = $${i++}`; vals.push(workspaceId); }
    if (userId)      { sql += ` AND user_id = $${i++}`;      vals.push(userId); }
    if (resourceType){ sql += ` AND resource_type = $${i++}`;vals.push(resourceType); }
    sql += ' ORDER BY created_at DESC';
    const result = await query(sql, vals);
    return result.rows;
  }

  async trackAccess(shareId, visitorInfo = {}) {
    const share = await this.getShare(shareId);
    if (!share) throw new Error('Share not found');
    if (share.settings?.expiresAt && new Date(share.settings.expiresAt) < new Date()) {
      throw new Error('Share has expired');
    }
    if (share.max_views && share.view_count >= share.max_views) {
      throw new Error('Share has reached maximum views');
    }
    await query(
      'UPDATE shares SET view_count = view_count + 1, updated_at = NOW() WHERE id = $1',
      [share.id]
    );
    return share;
  }

  async verifySharePassword(identifier, password) {
    const share = await this.getShare(identifier);
    if (!share) throw new Error('Share not found');
    if (!share.password_hash) return true;
    const hash = crypto.createHash('sha256').update(password).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(share.password_hash), Buffer.from(hash));
  }
}

module.exports = new ShareService();
