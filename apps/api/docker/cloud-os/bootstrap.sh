#!/bin/bash
#
# genofx-bootstrap — Cloud OS v3 Cosmo container startup
#
# Runs before XFCE. Fetches user profile + theme + snapshot from backend,
# applies them, then hands off to startxfce4.
#
# Required env vars (injected by Fargate task definition):
#   GENOFX_API_BASE        e.g. https://api.genofx.com
#   GENOFX_COSMO_ID        UUID of the cosmo (== session id)
#   GENOFX_USER_ID         User UUID
#   GENOFX_SESSION_TOKEN   Short-lived JWT for backend auth
#   GENOFX_S3_USERDATA_PREFIX  e.g. workspaces/42/userdata/
#
# Reference: .kiro/CLOUD_OS_V3_DECISIONS.md §8

set -euo pipefail

LOG_PREFIX="[genofx-bootstrap]"
HOME_DIR="/home/genofx"
BRANDING_DIR="/opt/branding"
SHARED_MOUNT="/opt/shared"

log() { echo "${LOG_PREFIX} $*"; }

# ─── 0. Sanity check env vars ────────────────────────────────────────────────
: "${GENOFX_API_BASE:?GENOFX_API_BASE not set}"
: "${GENOFX_COSMO_ID:?GENOFX_COSMO_ID not set}"
: "${GENOFX_SESSION_TOKEN:?GENOFX_SESSION_TOKEN not set}"

# ─── 1. Fetch bootstrap manifest from backend ────────────────────────────────
log "Fetching bootstrap manifest..."
MANIFEST_FILE="/tmp/genofx-bootstrap.json"
HTTP_STATUS=$(curl -sS -o "$MANIFEST_FILE" -w "%{http_code}" \
  -H "Authorization: Bearer ${GENOFX_SESSION_TOKEN}" \
  "${GENOFX_API_BASE}/api/cosmos/${GENOFX_COSMO_ID}/bootstrap" || echo "000")

if [ "$HTTP_STATUS" != "200" ]; then
  log "WARN: bootstrap fetch failed with HTTP $HTTP_STATUS — proceeding with defaults"
  MANIFEST_FILE=""
fi

# ─── 2. Restore snapshot from S3 (if any) ────────────────────────────────────
if [ -n "$MANIFEST_FILE" ]; then
  SNAPSHOT_KEY=$(jq -r '.data.snapshotUrl.key // empty' "$MANIFEST_FILE")
  if [ -n "$SNAPSHOT_KEY" ]; then
    log "Restoring snapshot from S3: $SNAPSHOT_KEY"
    if aws s3 cp "s3://${SNAPSHOTS_S3_BUCKET:-genofx-snapshots}/${SNAPSHOT_KEY}" /tmp/snapshot.tar.gz; then
      tar xzf /tmp/snapshot.tar.gz -C "$HOME_DIR" --strip-components=1 || log "WARN: snapshot extract failed"
      rm -f /tmp/snapshot.tar.gz
      log "Snapshot restored"
    else
      log "WARN: snapshot download failed — starting with fresh home dir"
    fi
  fi
fi

# ─── 3. Apply theme from manifest ────────────────────────────────────────────
if [ -n "$MANIFEST_FILE" ]; then
  WALLPAPER=$(jq -r '.data.theme.wallpaperUrl // empty' "$MANIFEST_FILE")
  if [ -n "$WALLPAPER" ] && [ -f "$WALLPAPER" ]; then
    mkdir -p "$HOME_DIR/.config/xfce4/xfconf/xfce-perchannel-xml"
    cat > "$HOME_DIR/.config/xfce4/xfconf/xfce-perchannel-xml/xfce4-desktop.xml" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<channel name="xfce4-desktop" version="1.0">
  <property name="backdrop" type="empty">
    <property name="screen0" type="empty">
      <property name="monitor0" type="empty">
        <property name="workspace0" type="empty">
          <property name="last-image" type="string" value="${WALLPAPER}"/>
        </property>
      </property>
    </property>
  </property>
</channel>
XML
    log "Wallpaper applied: $WALLPAPER"
  fi
fi

# ─── 4. Mount shared binaries (read-only) ────────────────────────────────────
if [ -n "$MANIFEST_FILE" ]; then
  BINARIES=$(jq -c '.data.binaries // []' "$MANIFEST_FILE")
  echo "$BINARIES" | jq -c '.[]' | while read -r bin; do
    MOUNT_PATH=$(echo "$bin" | jq -r '.mount_path')
    PACKAGE=$(echo "$bin" | jq -r '.package_name')
    if [ -d "${SHARED_MOUNT}/${PACKAGE}" ] && [ -n "$MOUNT_PATH" ]; then
      mkdir -p "$MOUNT_PATH"
      mount --bind -o ro "${SHARED_MOUNT}/${PACKAGE}" "$MOUNT_PATH" 2>/dev/null || \
        log "WARN: could not bind-mount $PACKAGE"
    fi
  done
fi

# ─── 5. Set up shutdown handler that syncs $HOME to S3 ───────────────────────
cleanup() {
  log "SIGTERM received — syncing home dir to S3..."
  TS=$(date -u +"%Y%m%dT%H%M%S")
  SNAPSHOT_PATH="/tmp/snapshot-${TS}.tar.gz"
  tar czf "$SNAPSHOT_PATH" -C "$HOME_DIR" . 2>/dev/null || true
  aws s3 cp "$SNAPSHOT_PATH" \
    "s3://${SNAPSHOTS_S3_BUCKET:-genofx-snapshots}/${GENOFX_S3_USERDATA_PREFIX:-workspaces/default/userdata/}snapshot-${TS}.tar.gz" \
    || log "WARN: shutdown snapshot upload failed"
  rm -f "$SNAPSHOT_PATH"
  exit 0
}
trap cleanup SIGTERM SIGINT

# ─── 6. Hand off to XFCE ─────────────────────────────────────────────────────
log "Starting XFCE session..."
chown -R genofx:genofx "$HOME_DIR" 2>/dev/null || true
exec su - genofx -c "DISPLAY=${DISPLAY:-:1} startxfce4"
