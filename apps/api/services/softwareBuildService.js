const { ACCOUNT_ID } = require('../config/awsIdentity.js');
/**
 * Software Build Service — Custom Software Building via AWS CodeBuild
 * 
 * Allows users to build custom software images using the KasmWeb base image.
 * User provides: software name + install command (or Dockerfile)
 * System: Builds Docker image via CodeBuild, pushes to ECR, adds to catalog.
 * 
 * Two modes:
 *   1. Simple: User provides apt package name → we generate Dockerfile from KasmWeb base
 *   2. Advanced: User provides full Dockerfile content
 * 
 * Built images go to: <account>.dkr.ecr.us-east-1.amazonaws.com/genofx-cloud-os:{slug}
 */

const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const { log } = require('../utils/logger');

const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const ECR_REPO = process.env.ECR_BASE || `${ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/genofx-cloud-os`;
const CODEBUILD_PROJECT = 'genofx-software-builder';
const KASMWEB_BASE = 'kasmweb/core-ubuntu-jammy:develop';

// Lazy-load AWS SDK (not available in all environments)
let codebuild = null;
function getCodeBuildClient() {
  if (!codebuild) {
    const { CodeBuildClient } = require('@aws-sdk/client-codebuild');
    codebuild = new CodeBuildClient({ region: AWS_REGION });
  }
  return codebuild;
}

/**
 * Generate a Dockerfile from simple install instructions
 * Uses KasmWeb base image so the result is a streamable desktop app
 */
function generateDockerfile({ installCommand, softwareName, entryCommand }) {
  return `FROM ${KASMWEB_BASE}
USER root

# Install ${softwareName}
RUN apt-get update && \\
    apt-get install -y --no-install-recommends ${installCommand} && \\
    apt-get clean && \\
    rm -rf /var/lib/apt/lists/*

${entryCommand ? `# Custom entry point\nENV LAUNCH_URL=http://localhost:${entryCommand}\n` : ''}

USER kasm-user
`;
}

/**
 * Start a software build job
 * @param {object} params
 * @param {string} params.userId - Who initiated the build
 * @param {string} params.name - Display name (e.g. "Audacity")
 * @param {string} params.slug - URL-safe name (e.g. "audacity")
 * @param {string} params.installCommand - apt package(s) to install (simple mode)
 * @param {string} params.dockerfileContent - Full Dockerfile (advanced mode)
 * @param {string} params.category - Category for catalog
 * @param {string} params.description - Description
 * @param {string} params.visibility - 'private' or 'public' (public goes to review)
 * @returns {object} { buildId, status, slug }
 */
async function startBuild({ userId, name, slug, installCommand, dockerfileContent, category = 'general', description = '', visibility = 'private' }) {
  if (!userId || !name || !slug) {
    throw new Error('userId, name, and slug are required');
  }

  // Generate or use provided Dockerfile
  const dockerfile = dockerfileContent || generateDockerfile({
    installCommand: installCommand || slug,
    softwareName: name,
  });

  const imageTag = `custom-${slug}-${Date.now()}`;
  const fullImageUri = `${ECR_REPO}:${imageTag}`;

  // Record build in DB
  const buildRecord = await db.query(
    `INSERT INTO software_catalog (name, slug, description, category, port, docker_image, app_type, status)
     VALUES ($1, $2, $3, $4, 6901, $5, 'streaming', 'building')
     ON CONFLICT (slug) DO UPDATE SET status = 'building', docker_image = $5, updated_at = NOW()
     RETURNING id`,
    [name, slug, description, category, fullImageUri]
  );

  // Trigger CodeBuild
  try {
    const { StartBuildCommand } = require('@aws-sdk/client-codebuild');
    const command = new StartBuildCommand({
      projectName: CODEBUILD_PROJECT,
      environmentVariablesOverride: [
        { name: 'DOCKERFILE_CONTENT', value: Buffer.from(dockerfile).toString('base64'), type: 'PLAINTEXT' },
        { name: 'IMAGE_TAG', value: imageTag, type: 'PLAINTEXT' },
        { name: 'ECR_REPO', value: ECR_REPO, type: 'PLAINTEXT' },
        { name: 'SOFTWARE_SLUG', value: slug, type: 'PLAINTEXT' },
      ],
      sourceTypeOverride: 'NO_SOURCE',
      buildspecOverride: `version: 0.2
phases:
  pre_build:
    commands:
      - echo "Logging in to ECR..."
      - aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin ${ECR_REPO.split('/')[0]}
      - echo "$DOCKERFILE_CONTENT" | base64 -d > Dockerfile
      - cat Dockerfile
  build:
    commands:
      - echo "Building image $IMAGE_TAG..."
      - docker build -t $ECR_REPO:$IMAGE_TAG .
  post_build:
    commands:
      - echo "Pushing image..."
      - docker push $ECR_REPO:$IMAGE_TAG
      - echo "Done!"
`,
    });

    const result = await getCodeBuildClient().send(command);
    const buildId = result.build?.id;

    log.info('[SoftwareBuild] Build started', { userId, slug, buildId, imageTag });

    return {
      buildId,
      status: 'building',
      slug,
      imageUri: fullImageUri,
      catalogId: buildRecord.rows[0]?.id,
    };
  } catch (error) {
    // Mark as failed
    await db.query(`UPDATE software_catalog SET status = 'failed' WHERE slug = $1`, [slug]);
    log.error('[SoftwareBuild] CodeBuild failed to start', { slug, error: error.message });
    throw error;
  }
}

/**
 * Check build status
 * @param {string} buildId - CodeBuild build ID
 */
async function getBuildStatus(buildId) {
  try {
    const { BatchGetBuildsCommand } = require('@aws-sdk/client-codebuild');
    const command = new BatchGetBuildsCommand({ ids: [buildId] });
    const result = await getCodeBuildClient().send(command);
    const build = result.builds?.[0];

    if (!build) return { status: 'unknown' };

    const status = build.buildStatus; // SUCCEEDED, FAILED, IN_PROGRESS, STOPPED
    return {
      status: status === 'IN_PROGRESS' ? 'building' : status.toLowerCase(),
      startTime: build.startTime,
      endTime: build.endTime,
      phases: build.phases?.map(p => ({ name: p.phaseType, status: p.phaseStatus, duration: p.durationInSeconds })),
    };
  } catch (error) {
    log.error('[SoftwareBuild] Status check failed', { buildId, error: error.message });
    return { status: 'error', error: error.message };
  }
}

/**
 * Mark a build as complete and activate the software in catalog
 * Called by CodeBuild webhook or polling
 */
async function completeBuild(slug, success = true) {
  const newStatus = success ? 'active' : 'failed';
  await db.query(
    `UPDATE software_catalog SET status = $2, updated_at = NOW() WHERE slug = $1`,
    [slug, newStatus]
  );
  log.info('[SoftwareBuild] Build completed', { slug, success });
}

module.exports = {
  startBuild,
  getBuildStatus,
  completeBuild,
  generateDockerfile,
};
