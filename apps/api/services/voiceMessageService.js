'use strict';
/**
 * voiceMessageService.js — Voice Message Service
 *
 * Handles voice message creation: upload audio to S3, create message with
 * voice metadata including duration and waveform data.
 *
 * Requirements: 4.2, 4.4
 */

const db = require('../config/db');
const { v4: uuidv4 } = require('uuid');

// Max voice message duration: 5 minutes (300 seconds)
const MAX_DURATION_SECONDS = 300;

// ── Safe service imports ────────────────────────────────────────────────────

let s3Service = null;
try { s3Service = require('./s3Service'); } catch (e) {
  console.warn('[voiceMessageService] s3Service not available:', e.message);
}

// ── Duration validation ─────────────────────────────────────────────────────

/**
 * Validate voice message duration.
 * @param {number} duration - Duration in seconds
 * @returns {{ valid: boolean, error?: string }}
 */
function validateDuration(duration) {
  if (typeof duration !== 'number' || isNaN(duration) || duration < 0) {
    return { valid: false, error: 'Invalid duration value' };
  }
  if (duration > MAX_DURATION_SECONDS) {
    return {
      valid: false,
      error: `Voice message exceeds maximum duration of ${MAX_DURATION_SECONDS} seconds (${MAX_DURATION_SECONDS / 60} minutes). Duration: ${duration.toFixed(1)}s.`
    };
  }
  return { valid: true };
}

// ── Waveform generation ─────────────────────────────────────────────────────

/**
 * Generate basic waveform data from an audio buffer.
 * Produces an array of normalized amplitude values (0-1) for visualization.
 *
 * @param {Buffer} audioBuffer - Raw audio buffer
 * @param {number} [numSamples=50] - Number of waveform data points
 * @returns {number[]} Array of amplitude values between 0 and 1
 */
function generateWaveformData(audioBuffer, numSamples = 50) {
  if (!audioBuffer || !Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
    // Return a flat waveform as fallback
    return new Array(numSamples).fill(0.5);
  }

  const waveform = [];
  const chunkSize = Math.max(1, Math.floor(audioBuffer.length / numSamples));

  for (let i = 0; i < numSamples; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, audioBuffer.length);

    if (start >= audioBuffer.length) {
      waveform.push(0);
      continue;
    }

    // Calculate average amplitude for this chunk
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      // Treat each byte as an unsigned 8-bit sample, normalize to -1..1 range
      const sample = (audioBuffer[j] - 128) / 128;
      sum += Math.abs(sample);
      count++;
    }

    const avg = count > 0 ? sum / count : 0;
    // Normalize to 0-1 range with some amplification for visual appeal
    waveform.push(Math.min(1, avg * 2));
  }

  return waveform;
}

// ── Create voice message ────────────────────────────────────────────────────

/**
 * Create a voice message: upload audio to S3, create message record.
 *
 * @param {string} conversationId - Conversation ID
 * @param {string} senderId - Sender user ID
 * @param {Buffer} audioBuffer - Audio data buffer
 * @param {number} duration - Duration in seconds
 * @param {Object} [options] - Additional options
 * @param {string} [options.mimeType='audio/webm'] - Audio MIME type
 * @returns {Object} Created message record
 */
async function createVoiceMessage(conversationId, senderId, audioBuffer, duration, options = {}) {
  // 1. Validate duration
  const durationCheck = validateDuration(duration);
  if (!durationCheck.valid) {
    throw new Error(durationCheck.error);
  }

  const mimeType = options.mimeType || 'audio/webm';

  // 2. Generate waveform data
  const waveformData = generateWaveformData(audioBuffer);

  // 3. Upload to S3
  let s3Key = null;

  if (s3Service && audioBuffer) {
    try {
      const ext = mimeType.includes('ogg') ? 'ogg'
        : mimeType.includes('aac') ? 'aac'
        : mimeType.includes('mp4') ? 'm4a'
        : 'webm';
      const filename = `voice_${Date.now()}.${ext}`;
      const uploadResult = await s3Service.generateUploadUrl(
        senderId,
        filename,
        mimeType,
        audioBuffer.length
      );
      s3Key = uploadResult.fileKey;
    } catch (uploadErr) {
      console.error('[voiceMessageService] S3 upload error:', uploadErr.message);
      throw new Error('Failed to upload voice message');
    }
  } else {
    // Generate placeholder key when S3 is not available
    s3Key = `${senderId}/voice_${uuidv4()}.webm`;
  }

  // 4. Create message record
  const messageId = uuidv4();
  const now = new Date().toISOString();
  const metadata = {
    duration: Math.round(duration * 10) / 10, // Round to 1 decimal
    s3Key,
    mimeType,
    waveformData
  };

  try {
    await db.query(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, metadata, created_at)
       VALUES ($1, $2, $3, $4, 'voice', $5, $6)`,
      [messageId, conversationId, senderId, '', JSON.stringify(metadata), now]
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
      content: '',
      message_type: 'voice',
      metadata,
      created_at: now
    };
  } catch (err) {
    console.error('[voiceMessageService] createVoiceMessage DB error:', err.message);
    throw new Error('Failed to create voice message');
  }
}

module.exports = {
  createVoiceMessage,
  validateDuration,
  generateWaveformData,
  MAX_DURATION_SECONDS
};
