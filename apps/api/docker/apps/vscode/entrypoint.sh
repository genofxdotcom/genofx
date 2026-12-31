#!/bin/bash
# GenofX VS Code — Entrypoint
# 1. Sync workspace from S3
# 2. Start code-server (no auth — GenofX handles auth at proxy level)
# 3. On SIGTERM: sync workspace back to S3

set -e

S3_BUCKET="${GENOFX_S3_BUCKET:-genofx-storage}"
S3_PREFIX="${GENOFX_S3_PREFIX:-users/${GENOFX_USER_ID}/apps/vscode}"
WORKSPACE="/home/coder/workspace"
AWS_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
ENDPOINT="${AWS_ENDPOINT_URL_S3:-}"

# Build aws s3 options (R2 uses endpoint-url)
S3_OPTS="--region ${AWS_REGION}"
if [ -n "$ENDPOINT" ]; then
  S3_OPTS="${S3_OPTS} --endpoint-url=${ENDPOINT}"
fi

echo "[GenofX VS Code] Starting..."
echo "[GenofX VS Code] User: ${GENOFX_USER_ID:-unknown}"

# Sync from S3/R2 if data exists
if aws s3 ls "s3://${S3_BUCKET}/${S3_PREFIX}/" ${S3_OPTS} 2>/dev/null | head -1 > /dev/null 2>&1; then
  echo "[GenofX VS Code] Syncing workspace from S3..."
  aws s3 sync "s3://${S3_BUCKET}/${S3_PREFIX}/" "${WORKSPACE}/" ${S3_OPTS} --quiet || true
fi

# Shutdown handler
shutdown_handler() {
  echo "[GenofX VS Code] Syncing workspace to S3..."
  aws s3 sync "${WORKSPACE}/" "s3://${S3_BUCKET}/${S3_PREFIX}/" \
    ${S3_OPTS} --quiet --delete \
    --exclude "node_modules/*" --exclude ".git/objects/*" || true
  echo "[GenofX VS Code] Done."
  exit 0
}
trap shutdown_handler SIGTERM SIGINT

# Start code-server (no password — auth handled by GenofX proxy)
exec code-server \
  --bind-addr 0.0.0.0:8080 \
  --auth none \
  --disable-telemetry \
  --disable-update-check \
  "${WORKSPACE}"
