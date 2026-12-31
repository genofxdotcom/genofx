# OSService Logging Strategy

## Overview

The OSService implements comprehensive logging for all operations to support production monitoring, debugging, and troubleshooting. All logs are structured for easy parsing and include relevant context information.

## Log Levels

### INFO Level
Used for successful operations and important state changes:
- Session started successfully
- Session stopped successfully
- Container launched successfully
- Cleanup completed
- Snapshot created
- User tier retrieved

**Example:**
```
[INFO] Session started successfully {
  sessionId: "session-456",
  userId: "user-123",
  containerId: "os-456",
  tier: "free",
  memory: 8192,
  vcpu: 2,
  snapshotId: null,
  streamUrl: "wss://stream.genofx.com/session-456"
}
```

### WARN Level
Used for recoverable errors and degraded operations:
- Snapshot lookup failed but continuing without snapshot
- User tier lookup failed, defaulting to free tier
- Session activity update failed (non-critical)
- Container launch retry attempt

**Example:**
```
[WARN] Database error retrieving user tier, defaulting to free {
  userId: "user-123",
  error: "Connection timeout",
  details: {
    originalError: "Connection timeout",
    code: "ECONNREFUSED"
  }
}
```

### ERROR Level
Used for critical failures that prevent operation completion:
- Session start failed
- Session stop failed
- Container launch failed after all retries
- Database errors during critical operations
- Validation errors

**Example:**
```
[ERROR] Session start failed with known error type {
  userId: "user-123",
  sessionId: "session-456",
  containerId: "os-456",
  errorType: "ContainerLaunchError",
  error: "Failed to launch Lambda container after 3 attempts",
  details: {
    containerId: "os-456",
    userId: "user-123",
    tier: "free",
    memory: 8192,
    vcpu: 2,
    snapshotId: null,
    lastError: "Timeout",
    attempts: 3
  }
}
```

### DEBUG Level
Used for detailed diagnostic information:
- User tier retrieved
- No snapshot found for user
- Snapshot found for user
- Database query details

**Example:**
```
[DEBUG] User tier retrieved {
  userId: "user-123",
  tier: "enterprise"
}
```

## Context Information

All logs include relevant context to enable efficient debugging and monitoring:

### Session-Related Logs
- `userId`: User identifier
- `sessionId`: Session identifier
- `containerId`: Container identifier
- `tier`: Subscription tier (free/enterprise)
- `memory`: Allocated memory in MB
- `vcpu`: Allocated vCPU count
- `snapshotId`: Associated snapshot ID (if any)
- `streamUrl`: WebRTC stream URL

### Container-Related Logs
- `containerId`: Container identifier
- `userId`: User identifier
- `tier`: Subscription tier
- `memory`: Allocated memory
- `vcpu`: Allocated vCPU count
- `snapshotId`: Snapshot to restore (if any)
- `attempt`: Current retry attempt number
- `maxAttempts`: Maximum retry attempts

### Error Logs
- `error`: Error message
- `errorType`: Error class name (ValidationError, DatabaseError, ContainerLaunchError)
- `details`: Error-specific details object
- `stack`: Stack trace (for unexpected errors)

### Database Error Logs
- `code`: Database error code (e.g., ECONNREFUSED)
- `originalError`: Original error message
- `detail`: PostgreSQL error detail (if available)

## Operations and Their Logging

### startSession(userId)

**Success Path:**
1. INFO: "Starting session" - Initial operation start
2. DEBUG: "User tier retrieved" - Tier lookup
3. DEBUG: "Found snapshot for user" or "No snapshot found for user" - Snapshot lookup
4. INFO: "Launching Lambda container" - Container launch start
5. INFO: "Lambda container launched successfully" - Container launch success
6. INFO: "Session started successfully" - Final success

**Error Path:**
1. ERROR: "Session start failed with known error type" - Operation failure
2. Includes errorType, error message, and details

### stopSession(sessionId)

**Success Path:**
1. INFO: "Stopping session" - Initial operation start
2. INFO: "Session stopped successfully" - Final success

**Error Path:**
1. ERROR: "Session stop failed with known error type" - Operation failure

### getSessionStatus(sessionId)

**Success Path:**
- No logs for successful retrieval (lightweight operation)

**Error Path:**
1. ERROR: "Get session status failed with known error type" - Operation failure

### listSessions(userId)

**Success Path:**
- No logs for successful retrieval (lightweight operation)

**Error Path:**
1. ERROR: "List sessions failed with known error type" - Operation failure

### updateSessionActivity(sessionId)

**Success Path:**
- No logs for successful update (lightweight operation)

**Error Path:**
1. WARN: "Failed to update session activity" - Non-critical failure

### cleanupExpiredSessions(maxAgeHours)

**Success Path:**
1. INFO: "Cleaned up expired sessions" - Includes deletedCount and maxAgeHours

**Error Path:**
1. ERROR: "Failed to cleanup expired sessions" - Operation failure

### launchLambdaContainer(containerId, userId, tier, memory, vcpu, snapshotId)

**Success Path:**
1. INFO: "Launching Lambda container" - Initial launch with attempt number
2. INFO: "Lambda container launched successfully" - Launch success

**Retry Path:**
1. WARN: "Container launch failed, retrying" - Retry attempt with error details

**Error Path:**
1. ERROR: "Container launch validation failed" - Validation error
2. ERROR: "Container launch failed after all retries" - Final failure after retries

### validateLaunchParameters(userId, tier, memory, vcpu)

**Error Path:**
- Throws ValidationError with detailed error list
- No logging (validation is synchronous)

## Error Classes and Details

### ValidationError
Thrown when input parameters are invalid.

**Details Include:**
- `errors`: Array of validation error messages
- `userId`: User identifier
- `tier`: Subscription tier
- `memory`: Memory value
- `vcpu`: vCPU value

### DatabaseError
Thrown when database operations fail.

**Details Include:**
- `originalError`: Original error message
- `code`: Database error code
- `detail`: PostgreSQL error detail
- `userId`: User identifier (if applicable)
- `sessionId`: Session identifier (if applicable)

### ContainerLaunchError
Thrown when container launch fails.

**Details Include:**
- `containerId`: Container identifier
- `userId`: User identifier
- `tier`: Subscription tier
- `memory`: Memory value
- `vcpu`: vCPU value
- `snapshotId`: Snapshot ID (if applicable)
- `lastError`: Last error message
- `attempts`: Number of attempts made

## Structured Logging Format

All logs use JSON format for easy parsing:

```json
{
  "timestamp": "2024-01-15 10:30:45",
  "level": "INFO",
  "message": "[OSService] Session started successfully",
  "userId": "user-123",
  "sessionId": "session-456",
  "containerId": "os-456",
  "tier": "free",
  "memory": 8192,
  "vcpu": 2
}
```

## Performance Considerations

- Logging adds minimal overhead (<100ms per operation)
- Structured logging enables efficient log aggregation
- Log levels allow filtering for different environments
- Asynchronous logging prevents blocking operations

## Monitoring and Alerting

### Key Metrics to Monitor
1. **Error Rate**: Count of ERROR level logs per minute
2. **Retry Rate**: Count of WARN level logs for retries
3. **Session Success Rate**: Ratio of successful to failed sessions
4. **Container Launch Time**: Duration of container launch operations
5. **Database Error Rate**: Count of database-related errors

### Alert Conditions
1. Error rate > 5% of operations
2. Container launch failures > 3 consecutive attempts
3. Database connection errors > 10 per minute
4. Session startup time > 30 seconds

## Log Retention

- **Error logs**: Retained for 30 days
- **Combined logs**: Retained for 7 days
- **Log rotation**: 5MB per file, max 5 files per type
- **Archival**: Older logs archived to S3 for long-term retention

## Debugging Guide

### Finding Session Issues
```bash
# Find all logs for a specific session
grep "session-456" combined.log

# Find all errors for a user
grep "user-123" error.log | grep ERROR

# Find container launch failures
grep "Container launch failed" error.log
```

### Analyzing Error Patterns
```bash
# Count errors by type
grep "errorType" combined.log | jq '.errorType' | sort | uniq -c

# Find most common errors
grep "ERROR" combined.log | jq '.error' | sort | uniq -c | sort -rn
```

### Performance Analysis
```bash
# Find slow operations
grep "Session started successfully" combined.log | jq '.duration' | sort -n | tail -10

# Find retry patterns
grep "Container launch failed, retrying" combined.log | wc -l
```

## Best Practices

1. **Always include context**: Every log should include userId, sessionId, or containerId
2. **Use appropriate levels**: INFO for success, WARN for recoverable errors, ERROR for failures
3. **Include error details**: Always include error message, type, and relevant context
4. **Log at operation boundaries**: Log at start and end of significant operations
5. **Avoid logging sensitive data**: Never log passwords, tokens, or personal information
6. **Use structured format**: Always use JSON format for machine parsing
7. **Include stack traces**: Include stack traces for unexpected errors

## Testing

All logging is tested in `osService.logging.test.js`:
- Log levels are appropriate for each operation
- Context information is included in all logs
- Error details are comprehensive
- Stack traces are included for unexpected errors
- Performance impact is minimal

Run tests with:
```bash
npm test -- services/__tests__/osService.logging.test.js
```

---

**Last Updated:** May 24, 2026
**Status:** Complete and Tested
