#!/bin/bash
# =============================================================================
# GenofX Cloud OS - Build and Push to ECR
# =============================================================================
# Builds the Cloud OS Docker image and pushes it to Amazon ECR.
# Requires: AWS CLI configured with appropriate permissions, Docker running.
#
# Usage:
#   ./build-and-push.sh                    # Build and push with auto-generated tag
#   ./build-and-push.sh v1.2.3             # Build and push with specific version tag
#   ./build-and-push.sh --build-only       # Build only, don't push
#   ./build-and-push.sh --no-cache         # Build without Docker cache
#
# Environment Variables:
#   AWS_REGION          - AWS region (default: ap-south-1)
#   AWS_ACCOUNT_ID      - AWS account ID (auto-detected if not set)
#   ECR_REPOSITORY      - ECR repository name (default: genofx/cloud-os)
# =============================================================================

set -euo pipefail

# --- Configuration ---
AWS_REGION="${AWS_REGION:-ap-south-1}"
ECR_REPOSITORY="${ECR_REPOSITORY:-genofx/cloud-os}"
IMAGE_NAME="genofx-cloud-os"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# --- Parse Arguments ---
VERSION_TAG=""
BUILD_ONLY=false
NO_CACHE=""

for arg in "$@"; do
    case "$arg" in
        --build-only)
            BUILD_ONLY=true
            ;;
        --no-cache)
            NO_CACHE="--no-cache"
            ;;
        v*)
            VERSION_TAG="$arg"
            ;;
        *)
            VERSION_TAG="$arg"
            ;;
    esac
done

# Auto-generate version tag if not provided
if [ -z "$VERSION_TAG" ]; then
    VERSION_TAG="v$(date +%Y%m%d-%H%M%S)"
fi

# --- Logging ---
log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"
}

log "=========================================="
log "GenofX Cloud OS - Build & Push"
log "=========================================="
log "Region:     ${AWS_REGION}"
log "Repository: ${ECR_REPOSITORY}"
log "Version:    ${VERSION_TAG}"
log "Build Only: ${BUILD_ONLY}"
log "=========================================="

# --- Step 1: Detect AWS Account ID ---
if [ -z "${AWS_ACCOUNT_ID:-}" ]; then
    log "Detecting AWS Account ID..."
    AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
    if [ -z "$AWS_ACCOUNT_ID" ]; then
        echo "ERROR: Failed to detect AWS Account ID. Ensure AWS CLI is configured."
        exit 1
    fi
fi
log "AWS Account: ${AWS_ACCOUNT_ID}"

ECR_URI="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPOSITORY}"
log "ECR URI:    ${ECR_URI}"

# --- Step 2: Generate wallpaper if needed ---
if [ -f "${SCRIPT_DIR}/branding/generate-wallpaper.sh" ]; then
    log "Checking wallpaper..."
    bash "${SCRIPT_DIR}/branding/generate-wallpaper.sh" || true
fi

# --- Step 3: Build Docker Image ---
log "Building Docker image..."
cd "$SCRIPT_DIR"

docker build \
    ${NO_CACHE} \
    --platform linux/amd64 \
    -t "${IMAGE_NAME}:${VERSION_TAG}" \
    -t "${IMAGE_NAME}:latest" \
    -t "${ECR_URI}:${VERSION_TAG}" \
    -t "${ECR_URI}:latest" \
    .

log "Docker image built successfully"
log "Image size:"
docker images "${IMAGE_NAME}:${VERSION_TAG}" --format "  {{.Repository}}:{{.Tag}} - {{.Size}}"

# --- Step 4: Push to ECR (unless build-only) ---
if [ "$BUILD_ONLY" = true ]; then
    log "Build-only mode. Skipping push."
    log "=========================================="
    log "BUILD COMPLETE"
    log "Local tags:"
    log "  ${IMAGE_NAME}:${VERSION_TAG}"
    log "  ${IMAGE_NAME}:latest"
    log "=========================================="
    exit 0
fi

# --- Step 5: Authenticate with ECR ---
log "Authenticating with ECR..."
aws ecr get-login-password --region "$AWS_REGION" | \
    docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

# --- Step 6: Ensure ECR Repository Exists ---
log "Ensuring ECR repository exists..."
aws ecr describe-repositories --repository-names "$ECR_REPOSITORY" --region "$AWS_REGION" 2>/dev/null || \
    aws ecr create-repository \
        --repository-name "$ECR_REPOSITORY" \
        --region "$AWS_REGION" \
        --image-scanning-configuration scanOnPush=true \
        --encryption-configuration encryptionType=AES256

# --- Step 7: Push Images ---
log "Pushing ${ECR_URI}:${VERSION_TAG}..."
docker push "${ECR_URI}:${VERSION_TAG}"

log "Pushing ${ECR_URI}:latest..."
docker push "${ECR_URI}:latest"

# --- Step 8: Verify Push ---
log "Verifying pushed image..."
aws ecr describe-images \
    --repository-name "$ECR_REPOSITORY" \
    --image-ids imageTag="${VERSION_TAG}" \
    --region "$AWS_REGION" \
    --query 'imageDetails[0].{Size:imageSizeInBytes,Pushed:imagePushedAt,Digest:imageDigest}' \
    --output table

# --- Done ---
log "=========================================="
log "BUILD & PUSH COMPLETE"
log "=========================================="
log "ECR Image:  ${ECR_URI}:${VERSION_TAG}"
log "ECR Latest: ${ECR_URI}:latest"
log "=========================================="
log ""
log "To use in ECS Task Definition:"
log "  image: ${ECR_URI}:${VERSION_TAG}"
log ""
log "To pull locally:"
log "  docker pull ${ECR_URI}:${VERSION_TAG}"
log "=========================================="
