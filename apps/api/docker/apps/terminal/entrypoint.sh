#!/bin/bash
# GenofX Terminal — Entrypoint
set -e

S3_BUCKET="${GENOFX_S3_BUCKET:-genofx-storage}"
S3_PREFIX="${GENOFX_S3_PREFIX:-users/${GENOFX_USER_ID}/apps/terminal}"
AWS_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
ENDPOINT="${AWS_ENDPOINT_URL_S3:-}"

# Build aws s3 options (R2 uses endpoint-url)
S3_OPTS="--region ${AWS_REGION}"
if [ -n "$ENDPOINT" ]; then
  S3_OPTS="${S3_OPTS} --endpoint-url=${ENDPOINT}"
fi

echo "[GenofX Terminal] Starting..."

# Sync home from S3/R2
if aws s3 ls "s3://${S3_BUCKET}/${S3_PREFIX}/" ${S3_OPTS} 2>/dev/null | head -1 > /dev/null 2>&1; then
  aws s3 sync "s3://${S3_BUCKET}/${S3_PREFIX}/" "/home/genofx/workspace/" ${S3_OPTS} --quiet || true
fi

# Shutdown handler
shutdown_handler() {
  aws s3 sync "/home/genofx/workspace/" "s3://${S3_BUCKET}/${S3_PREFIX}/" \
    ${S3_OPTS} --quiet --delete \
    --exclude "node_modules/*" || true
  exit 0
}
trap shutdown_handler SIGTERM SIGINT

# Start ttyd (web terminal on port 7681)
exec ttyd --port 7681 --writable bash
