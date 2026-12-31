#!/bin/bash
# GenofX Container Entrypoint — S3 Data Sync
#
# Handles:
# 1. On start: Download user's app data from S3 to /data
# 2. Run the app (CMD passed as arguments)
# 3. On SIGTERM/SIGINT: Sync /data back to S3, then exit
#
# Required env vars:
#   GENOFX_S3_BUCKET    - S3 bucket name (genofx-userdata)
#   GENOFX_USER_ID      - User ID
#   GENOFX_SESSION_ID   - Session ID (for logging)
#   GENOFX_DATA_DIR     - Local data directory (default: /data)
#
# Optional:
#   GENOFX_S3_PREFIX    - Custom S3 prefix (default: users/{userId}/apps/{slug})
#   GENOFX_APP_SLUG     - App slug for S3 path
#   GENOFX_SYNC_ENABLED - Set to "false" to skip sync (default: true)
#   GENOFX_API_BASE     - API base URL for status callbacks

set -e

DATA_DIR="${GENOFX_DATA_DIR:-/data}"
S3_BUCKET="${GENOFX_S3_BUCKET:-genofx-userdata}"
USER_ID="${GENOFX_USER_ID:-unknown}"
APP_SLUG="${GENOFX_APP_SLUG:-app}"
SESSION_ID="${GENOFX_SESSION_ID:-none}"
S3_PREFIX="${GENOFX_S3_PREFIX:-users/${USER_ID}/apps/${APP_SLUG}}"
SYNC_ENABLED="${GENOFX_SYNC_ENABLED:-true}"
SYNC_INTERVAL="${GENOFX_SYNC_INTERVAL:-300}"  # Background sync every 5 min

log() {
  echo "[genofx-sync] $(date '+%H:%M:%S') $1"
}

# Ensure data directory exists
mkdir -p "$DATA_DIR"

# ─── STEP 1: Download from S3 on startup ───
if [ "$SYNC_ENABLED" = "true" ]; then
  log "Downloading data from s3://${S3_BUCKET}/${S3_PREFIX}/ → ${DATA_DIR}/"
  aws s3 sync "s3://${S3_BUCKET}/${S3_PREFIX}/" "${DATA_DIR}/" --quiet 2>/dev/null || {
    log "No existing data in S3 (first run) or download failed — starting fresh"
  }
  log "Download complete. Data size: $(du -sh ${DATA_DIR} 2>/dev/null | cut -f1 || echo '0')"
else
  log "Sync disabled (GENOFX_SYNC_ENABLED=false)"
fi

# ─── STEP 2: Sync function (called on stop and periodically) ───
sync_to_s3() {
  if [ "$SYNC_ENABLED" != "true" ]; then return; fi
  log "Syncing ${DATA_DIR}/ → s3://${S3_BUCKET}/${S3_PREFIX}/"
  aws s3 sync "${DATA_DIR}/" "s3://${S3_BUCKET}/${S3_PREFIX}/" --delete --quiet 2>/dev/null || {
    log "ERROR: S3 sync failed!"
    return 1
  }
  log "Sync complete"
}

# ─── STEP 3: Background periodic sync ───
background_sync() {
  while true; do
    sleep "$SYNC_INTERVAL"
    sync_to_s3 || true
  done
}

if [ "$SYNC_ENABLED" = "true" ] && [ "$SYNC_INTERVAL" -gt 0 ]; then
  background_sync &
  BG_SYNC_PID=$!
fi

# ─── STEP 4: Trap signals for graceful shutdown ───
APP_PID=""
cleanup() {
  local exit_code=$?
  log "Received stop signal (exit code: $exit_code)"
  
  # Stop background sync
  if [ -n "$BG_SYNC_PID" ]; then
    kill "$BG_SYNC_PID" 2>/dev/null || true
  fi
  
  # Stop the app gracefully
  if [ -n "$APP_PID" ] && kill -0 "$APP_PID" 2>/dev/null; then
    log "Stopping app (PID: $APP_PID)..."
    kill -TERM "$APP_PID" 2>/dev/null || true
    # Wait up to 30 seconds for app to stop
    for i in $(seq 1 30); do
      kill -0 "$APP_PID" 2>/dev/null || break
      sleep 1
    done
    # Force kill if still running
    kill -9 "$APP_PID" 2>/dev/null || true
  fi
  
  # Final sync to S3
  log "Final S3 sync before exit..."
  sync_to_s3 || log "WARNING: Final sync failed — some data may be lost"
  
  log "Shutdown complete"
  exit $exit_code
}

trap cleanup SIGTERM SIGINT SIGHUP

# ─── STEP 5: Start the app ───
log "Starting app: $@"

# Execute the app command in the background so we can trap signals
"$@" &
APP_PID=$!

log "App started (PID: $APP_PID)"

# Wait for app to exit (or signal)
wait $APP_PID
EXIT_CODE=$?

log "App exited with code: $EXIT_CODE"

# Final sync on normal exit too
sync_to_s3 || true

exit $EXIT_CODE
