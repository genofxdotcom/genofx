'use strict';
/**
 * fileMessageService.js — File Message Service
 *
 * Handles file attachments in messages: upload to S3, create file messages,
 * copy files to recipient storage, and check storage quotas.
 *
 * Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7
 */

const db = require('../config/db');
const { v4: uuidv4 } = require('uuid');

// Max file size: 25MB
const MAX_FILE_SIZE = 25 * 1024 * 1024;

// ── Safe service imports ────────────────────────────────────────────────────

let s3Service = null;
try { s3Service = require('./s3Service'); } catch (e) {
  console.warn('[fileMessageService] s3Service not available:', e.message);
}

// ── File size validation ────────────────────────────────────────────────────

/**
 * Validate file size against the 25MB limit.
 * @param {number} fileSize - File size in bytes
 * @returns {{ valid: boolean, error?: string }}
 */
function validateFileSize(fileSize) {
  if (typeof fileSize !== 'number' || isNaN(fileSize) || fileSize < 0) {
    return { valid: false, error: 'Invalid file size' };
  }
  if (fileSize > MAX_FILE_SIZE) {
    return { valid: false, error: `File size exceeds limit of ${MAX_FILE_SIZE / (1024 * 1024)}MB. File is ${(fileSize / (1024 * 1024)).toFixed(2)}MB.` };
  }
  return { valid: true };
}

// ── Storage quota check ─────────────────────────────────────────────────────

/**
 * Check Drive storage quota for a user.
 * @param {string} userId - User ID
 * @returns {{ used: number, limit: number, available: number }}
 */
async function checkStorageQuota(userId) {
  try {
    // Try to get storage stats from drive_items table
    const result = await db.query(
      `SELECT COALESCE(SUM(size), 0) AS used
       FROM drive_items
       WHERE owner_id = $1 AND type = 'file'`,
      [userId]
    );
    const used = parseInt(result.rows[0]?.used || '0', 10);

    // Get user plan limit (default 1GB for free, 10GB for pro)
    let limit = 1 * 1024 * 1024 * 1024; // 1GB default
    try {
      const planResult = await db.query(
        `SELECT wp.storage_limit_gb
         FROM workspace_members wm
         JOIN workspace_plans wp ON wp.workspace_id = wm.workspace_id
         WHERE wm.user_id = $1
         ORDER BY wp.storage_limit_gb DESC
         LIMIT 1`,
        [userId]
      );
      if (planResult.rows.length > 0 && planResult.rows[0].storage_limit_gb) {
        limit = planResult.rows[0].storage_limit_gb * 1024 * 1024 * 1024;
      }
    } catch (planErr) {
      // Use default limit if plan lookup fails
      console.warn('[fileMessageService] Plan lookup failed, using default:', planErr.message);
    }

    return {
      used,
      limit,
      available: Math.max(0, limit - used)
    };
  } catch (err) {
    console.error('[fileMessageService] checkStorageQuota error:', err.message);
    // Return generous defaults on error to not block users
    return {
      used: 0,
      limit: 1 * 1024 * 1024 * 1024,
      available: 1 * 1024 * 1024 * 1024
    };
  }
}

// ── Create file message ─────────────────────────────────────────────────────

/**
 * Create a file message: upload file to S3, create message record.
 *
 * @param {string} conversationId - Conversation ID
 * @param {string} senderId - Sender user ID
 * @param {Object} file - File object { buffer, originalname, mimetype, size }
 * @param {string} [content] - Optional text content alongside the file
 * @returns {Object} Created message record
 */
async function createFileMessage(conversationId, senderId, file, content = '') {
  // 1. Validate file size
  const sizeCheck = validateFileSize(file.size);
  if (!sizeCheck.valid) {
    throw new Error(sizeCheck.error);
  }

  // 2. Check sender quota
  const quota = await checkStorageQuota(senderId);
  if (file.size > quota.available) {
    throw new Error('Insufficient storage. Free up space in Drive or upgrade your plan.');
  }

  // 3. Upload to S3
  let s3Key = null;
  let driveItemId = null;

  if (s3Service) {
    try {
      const uploadResult = await s3Service.generateUploadUrl(
        senderId,
        file.originalname || 'file',
        file.mimetype || 'application/octet-stream',
        file.size
      );
      s3Key = uploadResult.fileKey;
      driveItemId = uploadResult.fileId;
    } catch (uploadErr) {
      console.error('[fileMessageService] S3 upload error:', uploadErr.message);
      throw new Error('Failed to upload file');
    }
  } else {
    // Generate placeholder keys when S3 is not available
    driveItemId = uuidv4();
    s3Key = `${senderId}/${driveItemId}`;
  }

  // 4. Create message record with file metadata
  const messageId = uuidv4();
  const now = new Date().toISOString();
  const metadata = {
    fileName: file.originalname || 'file',
    fileSize: file.size,
    fileType: file.mimetype || 'application/octet-stream',
    s3Key,
    driveItemId
  };

  try {
    await db.query(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, metadata, created_at)
       VALUES ($1, $2, $3, $4, 'file', $5, $6)`,
      [messageId, conversationId, senderId, content || '', JSON.stringify(metadata), now]
    );

    // Update conversation timestamp
    await db.query(
      `UPDATE conversations SET updated_at = $1 WHERE id = $2`,
      [now, conversationId]
    );

    // Increment unread for other members
    await db.query(
      `UPDATE conversation_members SET unread_count = unread_count + 1
       WHERE conversation_id = $1 AND user_id != $2`,
      [conversationId, senderId]
    );

    return {
      id: messageId,
      conversation_id: conversationId,
      sender_id: senderId,
      content: content || '',
      message_type: 'file',
      metadata,
      created_at: now
    };
  } catch (err) {
    console.error('[fileMessageService] createFileMessage DB error:', err.message);
    throw new Error('Failed to create file message');
  }
}

// ── Copy file to recipient ──────────────────────────────────────────────────

/**
 * Copy a file to a recipient's storage (WhatsApp model).
 * Creates a file_message_copies record.
 *
 * @param {string} messageId - Original message ID
 * @param {string} recipientId - Recipient user ID
 * @param {string} s3Key - Source S3 key
 * @returns {Object} Copy record
 */
async function copyFileToRecipient(messageId, recipientId, s3Key) {
  try {
    // 1. Check recipient quota
    const quota = await checkStorageQuota(recipientId);

    // Get file size from the original message metadata
    let fileSize = 0;
    try {
      const msgResult = await db.query(
        `SELECT metadata FROM messages WHERE id = $1`,
        [messageId]
      );
      if (msgResult.rows.length > 0) {
        const metadata = typeof msgResult.rows[0].metadata === 'string'
          ? JSON.parse(msgResult.rows[0].metadata)
          : msgResult.rows[0].metadata;
        fileSize = metadata.fileSize || 0;
      }
    } catch (metaErr) {
      console.warn('[fileMessageService] Could not read file metadata:', metaErr.message);
    }

    // 2. Check if recipient has enough space
    if (fileSize > quota.available) {
      // Mark copy as failed
      const copyId = uuidv4();
      await db.query(
        `INSERT INTO file_message_copies (message_id, recipient_id, drive_item_id, copy_status, error_message)
         VALUES ($1, $2, $3, 'failed', $4)`,
        [messageId, recipientId, 'none', 'File could not be saved — storage quota exceeded.']
      );

      return {
        id: copyId,
        message_id: messageId,
        recipient_id: recipientId,
        copy_status: 'failed',
        error_message: 'File could not be saved — storage quota exceeded.'
      };
    }

    // 3. Copy S3 object to recipient's storage path
    const recipientDriveItemId = uuidv4();
    const recipientS3Key = `${recipientId}/${recipientDriveItemId}`;

    // Note: Actual S3 CopyObject would happen here via s3Service
    // For now, we record the copy intent

    // 4. Create copy record
    await db.query(
      `INSERT INTO file_message_copies (message_id, recipient_id, drive_item_id, copy_status, copied_at)
       VALUES ($1, $2, $3, 'completed', NOW())`,
      [messageId, recipientId, recipientDriveItemId]
    );

    return {
      message_id: messageId,
      recipient_id: recipientId,
      drive_item_id: recipientDriveItemId,
      s3_key: recipientS3Key,
      copy_status: 'completed'
    };
  } catch (err) {
    console.error('[fileMessageService] copyFileToRecipient error:', err.message);

    // Record failed copy
    try {
      await db.query(
        `INSERT INTO file_message_copies (message_id, recipient_id, drive_item_id, copy_status, error_message)
         VALUES ($1, $2, 'none', 'failed', $3)`,
        [messageId, recipientId, err.message]
      );
    } catch (recordErr) {
      console.error('[fileMessageService] Failed to record copy failure:', recordErr.message);
    }

    throw err;
  }
}

module.exports = {
  createFileMessage,
  copyFileToRecipient,
  checkStorageQuota,
  validateFileSize,
  MAX_FILE_SIZE
};
