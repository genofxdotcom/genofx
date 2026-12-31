const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');
const verifyToken = require('../middleware/authMiddleware');

// ── Safe service imports ────────────────────────────────────────────────────
let linkPreviewService = null;
try { linkPreviewService = require('../services/linkPreviewService'); } catch (e) {
  console.warn('[messages routes] linkPreviewService not available:', e.message);
}

let fileMessageService = null;
try { fileMessageService = require('../services/fileMessageService'); } catch (e) {
  console.warn('[messages routes] fileMessageService not available:', e.message);
}

let voiceMessageService = null;
try { voiceMessageService = require('../services/voiceMessageService'); } catch (e) {
  console.warn('[messages routes] voiceMessageService not available:', e.message);
}

const db = require('../config/db');

// All routes require authentication
router.use(verifyToken);

// Helper: Get user ID from request
const getUserId = (req) => req.user.sub;

// ============================================================================
// EXISTING ROUTES (preserved)
// ============================================================================

// Conversations
router.get('/conversations', messageController.getConversations);
router.get('/conversations/:id', messageController.getConversation);
router.post('/conversations/dm', messageController.createDM);
router.post('/conversations/channel', messageController.createChannel);
router.delete('/conversations/:id', messageController.deleteConversation);
router.delete('/conversations/:id/messages', messageController.clearConversation);

// Messages
router.get('/conversations/:id/messages', messageController.getMessages);
router.post('/conversations/:id/messages', messageController.sendMessage);

// ============================================================================
// ENHANCED: Edit message with history (PUT /:id)
// ============================================================================
router.put('/:id', async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      return res.status(400).json({ message: 'Content is required' });
    }

    const userId = getUserId(req);
    const messageId = req.params.id;

    // 1. Get the original message
    const msgResult = await db.query(
      `SELECT id, sender_id, content, conversation_id, created_at, deleted_at
       FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const message = msgResult.rows[0];

    if (message.deleted_at) {
      return res.status(404).json({ message: 'Message has been deleted' });
    }

    // 2. Verify ownership
    if (String(message.sender_id).trim() !== String(userId).trim()) {
      return res.status(403).json({ message: 'You can only edit your own messages' });
    }

    // 3. Enforce 24h edit window
    const createdAt = new Date(message.created_at);
    const now = new Date();
    const hoursSinceCreation = (now - createdAt) / (1000 * 60 * 60);

    if (hoursSinceCreation >= 24) {
      return res.status(403).json({ message: 'Messages can only be edited within 24 hours of sending.' });
    }

    // 4. Store previous content in edit history
    try {
      await db.query(
        `INSERT INTO message_edit_history (message_id, previous_content, edited_by, edited_at)
         VALUES ($1, $2, $3, NOW())`,
        [messageId, message.content, userId]
      );
    } catch (histErr) {
      console.warn('[messages] Edit history insert failed:', histErr.message);
      // Continue even if history fails — the edit itself is more important
    }

    // 5. Update the message
    await db.query(
      `UPDATE messages SET content = $1, edited_at = NOW() WHERE id = $2`,
      [content.trim(), messageId]
    );

    // 6. Broadcast edit via WebSocket
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`conversation:${message.conversation_id}`).emit('messageEdited', {
          id: messageId,
          conversation_id: message.conversation_id,
          content: content.trim(),
          edited_at: new Date().toISOString(),
          edited_by: userId
        });
      }
    } catch (wsErr) {
      console.warn('[messages] WebSocket broadcast failed:', wsErr.message);
    }

    res.json({
      success: true,
      message: {
        id: messageId,
        content: content.trim(),
        edited_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[messages] Edit message error:', error);
    res.status(500).json({ message: 'Failed to edit message' });
  }
});

// Delete message (existing controller)
router.delete('/:id', messageController.deleteMessage);

// Reactions (existing controller)
router.post('/:id/reactions', messageController.addReaction);
router.delete('/:id/reactions/:emoji', messageController.removeReaction);

// Read receipts
router.post('/conversations/:id/read', messageController.markAsRead);

// Search — full-text search across user's conversations using tsvector
router.get('/search', async (req, res) => {
  try {
    const { q, limit = 20 } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ message: 'Search query must be at least 2 characters' });
    }

    const userId = getUserId(req);
    const searchLimit = Math.min(parseInt(limit) || 20, 50);

    // Try tsvector search first, fall back to LIKE
    let results;
    try {
      const tsResult = await db.query(
        `SELECT m.id, m.conversation_id, m.sender_id, m.content, m.message_type, m.created_at,
                c.name AS conversation_name, c.type AS conversation_type
         FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
         JOIN conversations c ON c.id = m.conversation_id
         WHERE to_tsvector('english', m.content) @@ plainto_tsquery('english', $2)
           AND m.deleted_at IS NULL
         ORDER BY m.created_at DESC
         LIMIT $3`,
        [userId, q.trim(), searchLimit]
      );
      results = tsResult.rows;
    } catch (tsErr) {
      // Fallback to LIKE search if tsvector fails
      console.warn('[messages] tsvector search failed, falling back to LIKE:', tsErr.message);
      const likeResult = await db.query(
        `SELECT m.id, m.conversation_id, m.sender_id, m.content, m.message_type, m.created_at,
                c.name AS conversation_name, c.type AS conversation_type
         FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
         JOIN conversations c ON c.id = m.conversation_id
         WHERE LOWER(m.content) LIKE $2 AND m.deleted_at IS NULL
         ORDER BY m.created_at DESC
         LIMIT $3`,
        [userId, `%${q.trim().toLowerCase()}%`, searchLimit]
      );
      results = likeResult.rows;
    }

    // Group results by conversation
    const grouped = {};
    for (const row of results) {
      if (!grouped[row.conversation_id]) {
        grouped[row.conversation_id] = {
          conversation_id: row.conversation_id,
          conversation_name: row.conversation_name,
          conversation_type: row.conversation_type,
          messages: []
        };
      }
      grouped[row.conversation_id].messages.push({
        id: row.id,
        sender_id: row.sender_id,
        content: row.content,
        message_type: row.message_type,
        created_at: row.created_at
      });
    }

    res.json({ results: Object.values(grouped) });
  } catch (error) {
    console.error('[messages] Search error:', error);
    res.status(500).json({ message: 'Failed to search messages' });
  }
});

// Available users for DM
router.get('/users', messageController.getAvailableUsers);

// Search users by username for new chat
router.get('/users/search', messageController.searchUsersByUsername);

// Channel member management
router.post('/conversations/:id/members', messageController.addMember);
router.delete('/conversations/:id/members/:userId', messageController.removeMember);

// Leave conversation
router.post('/conversations/:id/leave', messageController.leaveConversation);

// Mute/unmute
router.post('/conversations/:id/mute', messageController.toggleMute);

// ============================================================================
// NEW ROUTES: Pin, Forward, Pinned list, Scheduled messages
// ============================================================================

// POST /:id/pin — Pin/unpin message (50-pin limit)
router.post('/:id/pin', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.id;

    // 1. Get the message
    const msgResult = await db.query(
      `SELECT id, conversation_id, is_pinned, deleted_at FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const message = msgResult.rows[0];

    if (message.deleted_at) {
      return res.status(404).json({ message: 'Message has been deleted' });
    }

    // 2. Verify user is a member of the conversation
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [message.conversation_id, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    const currentlyPinned = message.is_pinned === true;

    // 3. If pinning, check 50-pin limit
    if (!currentlyPinned) {
      const pinCountResult = await db.query(
        `SELECT COUNT(*) AS pin_count FROM messages
         WHERE conversation_id = $1 AND is_pinned = true AND deleted_at IS NULL`,
        [message.conversation_id]
      );

      const pinCount = parseInt(pinCountResult.rows[0].pin_count, 10);
      if (pinCount >= 50) {
        return res.status(400).json({ message: 'Maximum pinned messages reached (50). Unpin a message first.' });
      }
    }

    // 4. Toggle pin
    const newPinState = !currentlyPinned;
    await db.query(
      `UPDATE messages SET is_pinned = $1 WHERE id = $2`,
      [newPinState, messageId]
    );

    // 5. Broadcast pin event
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`conversation:${message.conversation_id}`).emit('messagePinned', {
          id: messageId,
          conversation_id: message.conversation_id,
          is_pinned: newPinState,
          pinned_by: userId
        });
      }
    } catch (wsErr) {
      console.warn('[messages] Pin broadcast failed:', wsErr.message);
    }

    res.json({ success: true, is_pinned: newPinState });
  } catch (error) {
    console.error('[messages] Pin message error:', error);
    res.status(500).json({ message: 'Failed to pin/unpin message' });
  }
});

// POST /:id/forward — Forward message to target conversation
router.post('/:id/forward', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.id;
    const { targetConversationId } = req.body;

    if (!targetConversationId) {
      return res.status(400).json({ message: 'targetConversationId is required' });
    }

    // 1. Get the original message
    const msgResult = await db.query(
      `SELECT id, content, message_type, metadata, deleted_at, conversation_id FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const original = msgResult.rows[0];

    if (original.deleted_at) {
      return res.status(404).json({ message: 'Message has been deleted' });
    }

    // 2. Verify user is member of source conversation
    const srcMember = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [original.conversation_id, userId]
    );

    if (srcMember.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of the source conversation' });
    }

    // 3. Verify user is member of target conversation
    const tgtMember = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [targetConversationId, userId]
    );

    if (tgtMember.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of the target conversation' });
    }

    // 4. Create forwarded message
    const { v4: uuidv4 } = require('uuid');
    const newMsgId = uuidv4();
    const now = new Date().toISOString();

    await db.query(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, metadata, forwarded_from_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [newMsgId, targetConversationId, userId, original.content,
       original.message_type || 'text', JSON.stringify(original.metadata || {}),
       messageId, now]
    );

    // Update target conversation timestamp
    await db.query(
      `UPDATE conversations SET updated_at = $1 WHERE id = $2`,
      [now, targetConversationId]
    );

    // Increment unread for other members in target
    await db.query(
      `UPDATE conversation_members SET unread_count = unread_count + 1
       WHERE conversation_id = $1 AND user_id != $2`,
      [targetConversationId, userId]
    );

    // 5. Broadcast to target conversation
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`conversation:${targetConversationId}`).emit('newMessage', {
          id: newMsgId,
          conversation_id: targetConversationId,
          sender_id: userId,
          content: original.content,
          message_type: original.message_type || 'text',
          forwarded_from_id: messageId,
          created_at: now,
          is_own: false
        });
      }
    } catch (wsErr) {
      console.warn('[messages] Forward broadcast failed:', wsErr.message);
    }

    res.json({
      success: true,
      message: {
        id: newMsgId,
        conversation_id: targetConversationId,
        content: original.content,
        forwarded_from_id: messageId,
        created_at: now
      }
    });
  } catch (error) {
    console.error('[messages] Forward message error:', error);
    res.status(500).json({ message: 'Failed to forward message' });
  }
});

// GET /conversations/:id/pinned — List pinned messages
router.get('/conversations/:id/pinned', async (req, res) => {
  try {
    const userId = getUserId(req);
    const conversationId = req.params.id;

    // Verify membership
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    const result = await db.query(
      `SELECT m.id, m.sender_id, m.content, m.message_type, m.metadata, m.created_at, m.edited_at
       FROM messages m
       WHERE m.conversation_id = $1 AND m.is_pinned = true AND m.deleted_at IS NULL
       ORDER BY m.created_at DESC`,
      [conversationId]
    );

    res.json({ pinned: result.rows });
  } catch (error) {
    console.error('[messages] Get pinned messages error:', error);
    res.status(500).json({ message: 'Failed to get pinned messages' });
  }
});

// GET /conversations/:id/scheduled — List user's scheduled messages
router.get('/conversations/:id/scheduled', async (req, res) => {
  try {
    const userId = getUserId(req);
    const conversationId = req.params.id;

    // Verify membership
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    const result = await db.query(
      `SELECT id, content, message_type, metadata, scheduled_at, created_at
       FROM messages
       WHERE conversation_id = $1 AND sender_id = $2 AND status = 'scheduled'
         AND deleted_at IS NULL
       ORDER BY scheduled_at ASC`,
      [conversationId, userId]
    );

    res.json({ scheduled: result.rows });
  } catch (error) {
    console.error('[messages] Get scheduled messages error:', error);
    res.status(500).json({ message: 'Failed to get scheduled messages' });
  }
});

// PUT /scheduled/:id — Edit scheduled message
router.put('/scheduled/:id', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.id;
    const { content, scheduledAt } = req.body;

    if (!content && !scheduledAt) {
      return res.status(400).json({ message: 'content or scheduledAt is required' });
    }

    // Verify ownership and scheduled status
    const msgResult = await db.query(
      `SELECT id, sender_id, status FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const message = msgResult.rows[0];

    if (String(message.sender_id).trim() !== String(userId).trim()) {
      return res.status(403).json({ message: 'You can only edit your own scheduled messages' });
    }

    if (message.status !== 'scheduled') {
      return res.status(400).json({ message: 'Only scheduled messages can be edited this way' });
    }

    // Build update
    const updates = [];
    const params = [];
    let paramIdx = 1;

    if (content) {
      updates.push(`content = $${paramIdx++}`);
      params.push(content.trim());
    }
    if (scheduledAt) {
      const scheduledDate = new Date(scheduledAt);
      if (isNaN(scheduledDate.getTime()) || scheduledDate <= new Date()) {
        return res.status(400).json({ message: 'scheduledAt must be a valid future date' });
      }
      updates.push(`scheduled_at = $${paramIdx++}`);
      params.push(scheduledDate.toISOString());
    }

    params.push(messageId);
    await db.query(
      `UPDATE messages SET ${updates.join(', ')} WHERE id = $${paramIdx}`,
      params
    );

    res.json({ success: true });
  } catch (error) {
    console.error('[messages] Edit scheduled message error:', error);
    res.status(500).json({ message: 'Failed to edit scheduled message' });
  }
});

// DELETE /scheduled/:id — Cancel scheduled message
router.delete('/scheduled/:id', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.id;

    // Verify ownership and scheduled status
    const msgResult = await db.query(
      `SELECT id, sender_id, status FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const message = msgResult.rows[0];

    if (String(message.sender_id).trim() !== String(userId).trim()) {
      return res.status(403).json({ message: 'You can only cancel your own scheduled messages' });
    }

    if (message.status !== 'scheduled') {
      return res.status(400).json({ message: 'Only scheduled messages can be cancelled' });
    }

    // Soft-delete the scheduled message
    await db.query(
      `UPDATE messages SET deleted_at = NOW(), status = 'cancelled' WHERE id = $1`,
      [messageId]
    );

    res.json({ success: true });
  } catch (error) {
    console.error('[messages] Cancel scheduled message error:', error);
    res.status(500).json({ message: 'Failed to cancel scheduled message' });
  }
});

// ============================================================================
// NEW ROUTES: Polls
// ============================================================================

// POST /conversations/:id/polls — Create poll message
router.post('/conversations/:id/polls', async (req, res) => {
  try {
    const userId = getUserId(req);
    const conversationId = req.params.id;
    const { question, options } = req.body;

    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return res.status(400).json({ message: 'Poll question is required' });
    }

    if (!Array.isArray(options) || options.length < 2 || options.length > 10) {
      return res.status(400).json({ message: 'Polls require between 2 and 10 options' });
    }

    // Verify membership
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [conversationId, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    // Create poll message
    const { v4: uuidv4 } = require('uuid');
    const messageId = uuidv4();
    const now = new Date().toISOString();

    const pollOptions = options.map((opt, idx) => ({
      id: `option_${idx}`,
      text: typeof opt === 'string' ? opt.trim() : String(opt).trim(),
      votes: 0
    }));

    const metadata = {
      poll: {
        question: question.trim(),
        options: pollOptions,
        createdBy: userId,
        isClosed: false,
        totalVotes: 0
      }
    };

    await db.query(
      `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, metadata, created_at)
       VALUES ($1, $2, $3, $4, 'poll', $5, $6)`,
      [messageId, conversationId, userId, question.trim(), JSON.stringify(metadata), now]
    );

    // Update conversation timestamp
    await db.query(
      `UPDATE conversations SET updated_at = $1 WHERE id = $2`,
      [now, conversationId]
    );

    // Increment unread
    await db.query(
      `UPDATE conversation_members SET unread_count = unread_count + 1
       WHERE conversation_id = $1 AND user_id != $2`,
      [conversationId, userId]
    );

    // Broadcast
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`conversation:${conversationId}`).emit('newMessage', {
          id: messageId,
          conversation_id: conversationId,
          sender_id: userId,
          content: question.trim(),
          message_type: 'poll',
          metadata,
          created_at: now,
          is_own: false
        });
      }
    } catch (wsErr) {
      console.warn('[messages] Poll broadcast failed:', wsErr.message);
    }

    res.json({
      success: true,
      message: {
        id: messageId,
        conversation_id: conversationId,
        content: question.trim(),
        message_type: 'poll',
        metadata,
        created_at: now
      }
    });
  } catch (error) {
    console.error('[messages] Create poll error:', error);
    res.status(500).json({ message: 'Failed to create poll' });
  }
});

// POST /polls/:messageId/vote — Vote on poll option (UPSERT)
router.post('/polls/:messageId/vote', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.messageId;
    const { optionId } = req.body;

    if (!optionId) {
      return res.status(400).json({ message: 'optionId is required' });
    }

    // 1. Get the poll message
    const msgResult = await db.query(
      `SELECT id, conversation_id, metadata, message_type, deleted_at FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Poll not found' });
    }

    const message = msgResult.rows[0];

    if (message.deleted_at) {
      return res.status(404).json({ message: 'Poll has been deleted' });
    }

    if (message.message_type !== 'poll') {
      return res.status(400).json({ message: 'Message is not a poll' });
    }

    const metadata = typeof message.metadata === 'string'
      ? JSON.parse(message.metadata)
      : message.metadata;

    if (metadata.poll?.isClosed) {
      return res.status(400).json({ message: 'This poll is closed.' });
    }

    // Validate option exists
    const validOption = metadata.poll?.options?.find(o => o.id === optionId);
    if (!validOption) {
      return res.status(400).json({ message: 'Invalid poll option' });
    }

    // 2. Verify membership
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [message.conversation_id, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    // 3. UPSERT vote (single vote per user per poll)
    await db.query(
      `INSERT INTO poll_votes (message_id, user_id, option_id, voted_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (message_id, user_id)
       DO UPDATE SET option_id = $3, voted_at = NOW()`,
      [messageId, userId, optionId]
    );

    // 4. Get updated vote counts
    const votesResult = await db.query(
      `SELECT option_id, COUNT(*) AS vote_count
       FROM poll_votes WHERE message_id = $1
       GROUP BY option_id`,
      [messageId]
    );

    const voteCounts = {};
    let totalVotes = 0;
    for (const row of votesResult.rows) {
      voteCounts[row.option_id] = parseInt(row.vote_count, 10);
      totalVotes += parseInt(row.vote_count, 10);
    }

    // Update metadata with new counts
    if (metadata.poll?.options) {
      for (const opt of metadata.poll.options) {
        opt.votes = voteCounts[opt.id] || 0;
      }
      metadata.poll.totalVotes = totalVotes;
    }

    await db.query(
      `UPDATE messages SET metadata = $1 WHERE id = $2`,
      [JSON.stringify(metadata), messageId]
    );

    // 5. Broadcast updated results
    try {
      const io = req.app.get('io');
      if (io) {
        io.to(`conversation:${message.conversation_id}`).emit('pollUpdated', {
          messageId,
          conversation_id: message.conversation_id,
          metadata,
          votedBy: userId
        });
      }
    } catch (wsErr) {
      console.warn('[messages] Poll vote broadcast failed:', wsErr.message);
    }

    res.json({ success: true, metadata });
  } catch (error) {
    console.error('[messages] Poll vote error:', error);
    res.status(500).json({ message: 'Failed to vote on poll' });
  }
});

// GET /polls/:messageId/results — Get poll results with vote counts
router.get('/polls/:messageId/results', async (req, res) => {
  try {
    const userId = getUserId(req);
    const messageId = req.params.messageId;

    // 1. Get the poll message
    const msgResult = await db.query(
      `SELECT id, conversation_id, metadata, message_type, deleted_at FROM messages WHERE id = $1`,
      [messageId]
    );

    if (msgResult.rows.length === 0) {
      return res.status(404).json({ message: 'Poll not found' });
    }

    const message = msgResult.rows[0];

    if (message.deleted_at || message.message_type !== 'poll') {
      return res.status(404).json({ message: 'Poll not found' });
    }

    // 2. Verify membership
    const memberResult = await db.query(
      `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
      [message.conversation_id, userId]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({ message: 'Not a member of this conversation' });
    }

    // 3. Get vote counts
    const votesResult = await db.query(
      `SELECT option_id, COUNT(*) AS vote_count
       FROM poll_votes WHERE message_id = $1
       GROUP BY option_id`,
      [messageId]
    );

    const voteCounts = {};
    let totalVotes = 0;
    for (const row of votesResult.rows) {
      voteCounts[row.option_id] = parseInt(row.vote_count, 10);
      totalVotes += parseInt(row.vote_count, 10);
    }

    // 4. Get user's vote
    const userVoteResult = await db.query(
      `SELECT option_id FROM poll_votes WHERE message_id = $1 AND user_id = $2`,
      [messageId, userId]
    );

    const metadata = typeof message.metadata === 'string'
      ? JSON.parse(message.metadata)
      : message.metadata;

    // Enrich options with vote counts
    const options = (metadata.poll?.options || []).map(opt => ({
      ...opt,
      votes: voteCounts[opt.id] || 0
    }));

    res.json({
      messageId,
      question: metadata.poll?.question,
      options,
      totalVotes,
      isClosed: metadata.poll?.isClosed || false,
      userVote: userVoteResult.rows[0]?.option_id || null
    });
  } catch (error) {
    console.error('[messages] Get poll results error:', error);
    res.status(500).json({ message: 'Failed to get poll results' });
  }
});

module.exports = router;
