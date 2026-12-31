'use strict';

const { query } = require('../config/db');
const { v4: uuidv4 } = require('uuid');

/**
 * AI Agent Memory Service  —  RDS PostgreSQL implementation
 * Manages session-based and persistent memory for AI agents.
 *
 * Table: ai_memory (auto-created on first use)
 *   id          UUID   PK
 *   session_id  TEXT   NOT NULL  (indexed)
 *   role        TEXT   'user' | 'assistant' | 'system'
 *   content     TEXT
 *   created_at  TIMESTAMPTZ
 *   expires_at  TIMESTAMPTZ   (30-day TTL for persistent, NULL for session)
 */

// In-memory storage for non-persistent sessions (reset on restart)
const sessionStore = new Map();

let _initialized = false;

/**
 * Ensure the ai_memory table exists.
 */
async function init() {
    if (_initialized) return;
    try {
        await query(`
            CREATE TABLE IF NOT EXISTS ai_memory (
                id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                session_id  TEXT NOT NULL,
                role        TEXT NOT NULL DEFAULT 'user',
                content     TEXT NOT NULL DEFAULT '',
                created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                expires_at  TIMESTAMPTZ
            )
        `);
        await query(`CREATE INDEX IF NOT EXISTS idx_ai_memory_session ON ai_memory (session_id, created_at)`);
        _initialized = true;
    } catch (err) {
        console.error('[MemoryService] Table init error:', err.message);
    }
}

/**
 * Add a message to memory.
 * @param {string} sessionId
 * @param {object} message  { role, content }
 * @param {object} config   { type: 'session'|'persistent', windowSize }
 */
async function addMessage(sessionId, message, config = {}) {
    const memoryType = config.type || 'session';

    if (memoryType === 'persistent') {
        await init();
        try {
            const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days
            await query(
                `INSERT INTO ai_memory (id, session_id, role, content, expires_at)
                 VALUES ($1, $2, $3, $4, $5)`,
                [uuidv4(), sessionId, message.role, message.content, expiresAt]
            );
        } catch (error) {
            console.error('[MemoryService] Failed to persist message:', error.message);
        }
    } else {
        // In-memory session store (fast, non-durable)
        if (!sessionStore.has(sessionId)) {
            sessionStore.set(sessionId, []);
        }
        sessionStore.get(sessionId).push({
            ...message,
            id: uuidv4(),
            timestamp: new Date().toISOString()
        });
    }
}

/**
 * Retrieve context (history) for a session.
 * Returns messages formatted for LLM: [{ role, content }]
 */
async function getContext(sessionId, config = {}) {
    const memoryType = config.type || 'session';
    const limit = config.windowSize || 10;

    let messages = [];

    if (memoryType === 'persistent') {
        await init();
        try {
            const result = await query(
                `SELECT role, content
                 FROM ai_memory
                 WHERE session_id = $1
                   AND (expires_at IS NULL OR expires_at > NOW())
                 ORDER BY created_at ASC
                 LIMIT $2`,
                [sessionId, limit]
            );
            messages = result.rows || [];
        } catch (error) {
            console.error('[MemoryService] Failed to fetch context:', error.message);
            return [];
        }
    } else {
        const all = sessionStore.get(sessionId) || [];
        messages = all.slice(-limit);
    }

    return messages.map(m => ({ role: m.role, content: m.content }));
}

/**
 * Clear memory for a session.
 */
async function clearMemory(sessionId, config = {}) {
    if (config.type === 'persistent') {
        await init();
        try {
            await query(`DELETE FROM ai_memory WHERE session_id = $1`, [sessionId]);
        } catch (error) {
            console.error('[MemoryService] Failed to clear memory:', error.message);
        }
    } else {
        sessionStore.delete(sessionId);
    }
}

module.exports = {
    init,
    addMessage,
    getContext,
    clearMemory
};
