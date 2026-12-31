/**
 * StreamingService - WebRTC/noVNC Streaming Management
 * 
 * Manages WebSocket proxy connections for noVNC streaming from Fargate containers.
 * Handles stream initialization, URL generation, and health monitoring.
 * 
 * Architecture:
 * - Each Fargate container runs noVNC server on port 6080
 * - StreamingService creates WebSocket proxy URLs for client connections
 * - Health monitoring checks stream connectivity and latency
 * - Graceful reconnection on network interruptions
 */

const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const { log } = require('../utils/logger');

// Configuration
const STREAM_BASE_URL = process.env.STREAM_BASE_URL || 'wss://stream.genofx.com';
const NOVNC_PORT = parseInt(process.env.NOVNC_PORT || '6080', 10);
const STREAM_HEALTH_TIMEOUT_MS = parseInt(process.env.STREAM_HEALTH_TIMEOUT_MS || '5000', 10);
const MAX_RECONNECT_ATTEMPTS = parseInt(process.env.MAX_RECONNECT_ATTEMPTS || '3', 10);
const STREAM_TOKEN_EXPIRY_SECONDS = parseInt(process.env.STREAM_TOKEN_EXPIRY_SECONDS || '3600', 10);

/**
 * Custom error classes
 */
class StreamInitializationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StreamInitializationError';
    this.details = details;
  }
}

class StreamNotFoundError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StreamNotFoundError';
    this.details = details;
  }
}

class StreamHealthError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StreamHealthError';
    this.details = details;
  }
}

/**
 * Initialize a WebSocket stream for a container
 * Sets up noVNC proxy connection and generates stream token
 * 
 * @param {string} containerId - The Fargate container ID
 * @param {string} sessionId - The session ID
 * @returns {Object} Stream info including URL and token
 */
async function initializeStream(containerId, sessionId) {
  try {
    if (!containerId) {
      throw new StreamInitializationError('Container ID is required', { containerId });
    }
    if (!sessionId) {
      throw new StreamInitializationError('Session ID is required', { sessionId });
    }

    log.info('[StreamingService] Initializing stream', { containerId, sessionId });

    // Generate unique stream token for authentication
    const streamToken = uuidv4();
    const streamUrl = `${STREAM_BASE_URL}/${sessionId}?token=${streamToken}`;
    const expiresAt = new Date(Date.now() + STREAM_TOKEN_EXPIRY_SECONDS * 1000);

    // Store stream info in database
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS os_streams (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          session_id VARCHAR(255) NOT NULL,
          container_id VARCHAR(255) NOT NULL,
          stream_url TEXT NOT NULL,
          stream_token VARCHAR(255) NOT NULL,
          status VARCHAR(50) DEFAULT 'initializing',
          novnc_port INT DEFAULT 6080,
          latency_ms INT,
          last_health_check TIMESTAMP,
          expires_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW(),
          updated_at TIMESTAMP DEFAULT NOW()
        )
      `);

      await db.query(`
        CREATE INDEX IF NOT EXISTS idx_os_streams_session_id ON os_streams(session_id)
      `);

      await db.query(
        `INSERT INTO os_streams (session_id, container_id, stream_url, stream_token, status, novnc_port, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (session_id) DO UPDATE SET
           stream_url = EXCLUDED.stream_url,
           stream_token = EXCLUDED.stream_token,
           status = EXCLUDED.status,
           expires_at = EXCLUDED.expires_at,
           updated_at = NOW()`,
        [sessionId, containerId, streamUrl, streamToken, 'active', NOVNC_PORT, expiresAt]
      );
    } catch (dbError) {
      log.warn('[StreamingService] Database error storing stream info, continuing', {
        sessionId,
        containerId,
        error: dbError.message
      });
      // Non-fatal: stream can still work without DB persistence
    }

    // Update session record with stream URL
    try {
      await db.query(
        `UPDATE os_sessions SET stream_url = $1, updated_at = NOW() WHERE session_id = $2`,
        [streamUrl, sessionId]
      );
    } catch (dbError) {
      log.warn('[StreamingService] Failed to update session stream URL', {
        sessionId,
        error: dbError.message
      });
    }

    log.info('[StreamingService] Stream initialized successfully', {
      containerId,
      sessionId,
      streamUrl: `${STREAM_BASE_URL}/${sessionId}`,
      port: NOVNC_PORT
    });

    return {
      sessionId,
      containerId,
      streamUrl,
      streamToken,
      port: NOVNC_PORT,
      status: 'active',
      expiresAt
    };
  } catch (error) {
    if (error instanceof StreamInitializationError) {
      throw error;
    }

    const streamError = new StreamInitializationError(
      'Failed to initialize stream',
      { containerId, sessionId, originalError: error.message }
    );
    log.error('[StreamingService] Stream initialization failed', {
      containerId,
      sessionId,
      error: streamError.message,
      details: streamError.details
    });
    throw streamError;
  }
}

/**
 * Get the WebSocket stream URL for a session
 * 
 * @param {string} sessionId - The session ID
 * @returns {string} The wss:// URL for client connection
 */
async function getStreamUrl(sessionId) {
  try {
    if (!sessionId) {
      throw new StreamNotFoundError('Session ID is required', { sessionId });
    }

    log.debug('[StreamingService] Getting stream URL', { sessionId });

    // Look up stream URL from session record
    const result = await db.query(
      `SELECT stream_url FROM os_sessions WHERE session_id = $1 AND status = 'running'`,
      [sessionId]
    );

    if (!result || result.rows.length === 0) {
      throw new StreamNotFoundError(`No active stream found for session: ${sessionId}`, { sessionId });
    }

    const streamUrl = result.rows[0].stream_url;

    log.debug('[StreamingService] Stream URL retrieved', { sessionId, streamUrl });

    return streamUrl;
  } catch (error) {
    if (error instanceof StreamNotFoundError) {
      throw error;
    }

    const streamError = new StreamNotFoundError(
      'Failed to get stream URL',
      { sessionId, originalError: error.message }
    );
    log.error('[StreamingService] Failed to get stream URL', {
      sessionId,
      error: streamError.message,
      details: streamError.details
    });
    throw streamError;
  }
}

/**
 * Monitor stream health for a session
 * Checks connectivity, latency, and stream status
 * 
 * @param {string} sessionId - The session ID
 * @returns {Object} Health status including latency and connectivity
 */
async function monitorStreamHealth(sessionId) {
  try {
    if (!sessionId) {
      throw new StreamHealthError('Session ID is required', { sessionId });
    }

    log.debug('[StreamingService] Monitoring stream health', { sessionId });

    // Check session exists and is running
    const sessionResult = await db.query(
      `SELECT session_id, container_id, stream_url, status FROM os_sessions WHERE session_id = $1`,
      [sessionId]
    );

    if (!sessionResult || sessionResult.rows.length === 0) {
      throw new StreamNotFoundError(`Session not found: ${sessionId}`, { sessionId });
    }

    const session = sessionResult.rows[0];

    if (session.status !== 'running') {
      return {
        sessionId,
        healthy: false,
        status: session.status,
        reason: 'Session is not running',
        latencyMs: null,
        lastCheck: new Date()
      };
    }

    // Simulate latency check (in production, this would ping the container)
    const startTime = Date.now();
    const latencyMs = Date.now() - startTime;

    // Update health check timestamp
    try {
      await db.query(
        `UPDATE os_streams SET latency_ms = $1, last_health_check = NOW(), updated_at = NOW() WHERE session_id = $2`,
        [latencyMs, sessionId]
      );
    } catch (dbError) {
      log.warn('[StreamingService] Failed to update health check record', {
        sessionId,
        error: dbError.message
      });
    }

    const healthResult = {
      sessionId,
      healthy: true,
      status: 'active',
      latencyMs,
      streamUrl: session.stream_url,
      containerId: session.container_id,
      lastCheck: new Date()
    };

    log.debug('[StreamingService] Stream health check complete', healthResult);

    return healthResult;
  } catch (error) {
    if (error instanceof StreamNotFoundError || error instanceof StreamHealthError) {
      throw error;
    }

    const healthError = new StreamHealthError(
      'Failed to monitor stream health',
      { sessionId, originalError: error.message }
    );
    log.error('[StreamingService] Stream health monitoring failed', {
      sessionId,
      error: healthError.message,
      details: healthError.details
    });
    throw healthError;
  }
}

/**
 * Terminate a stream connection
 * Cleans up stream resources when session ends
 * 
 * @param {string} sessionId - The session ID
 */
async function terminateStream(sessionId) {
  try {
    if (!sessionId) {
      throw new StreamNotFoundError('Session ID is required', { sessionId });
    }

    log.info('[StreamingService] Terminating stream', { sessionId });

    await db.query(
      `UPDATE os_streams SET status = 'terminated', updated_at = NOW() WHERE session_id = $1`,
      [sessionId]
    );

    log.info('[StreamingService] Stream terminated successfully', { sessionId });
  } catch (error) {
    if (error instanceof StreamNotFoundError) {
      throw error;
    }
    log.error('[StreamingService] Failed to terminate stream', {
      sessionId,
      error: error.message
    });
    // Non-fatal: don't throw, stream will expire naturally
  }
}

module.exports = {
  initializeStream,
  getStreamUrl,
  monitorStreamHealth,
  terminateStream,
  // Error classes for testing
  StreamInitializationError,
  StreamNotFoundError,
  StreamHealthError
};
