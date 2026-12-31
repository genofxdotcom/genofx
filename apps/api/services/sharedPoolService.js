/**
 * Shared Pool Service - Hash-based Binary Deduplication
 * 
 * Manages the shared software binary registry for Cloud OS.
 * Binaries are identified by SHA-256 hash. Identical binaries across
 * workspaces share a single S3 object, mounted read-only into containers.
 * 
 * Functions:
 * - checkHash(sha256Hash) - lookup in shared_binary_registry
 * - registerBinary(hash, s3Key, packageName, version, sizeBytes, mountPath, workspaceId)
 * - mountBinary(workspaceId, binaryId, userId) - mount shared binary to workspace
 * - unmountBinary(workspaceId, binaryId) - unmount binary from workspace
 * - listMounts(workspaceId) - list all mounted binaries for workspace
 */

const db = require('../config/db');
const { log } = require('../utils/logger');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

// S3 configuration for shared binary pool
const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  }
});

const SHARED_POOL_BUCKET = process.env.S3_SHARED_POOL_BUCKET || 'genofx-shared-binaries';

/**
 * Check if a binary with the given SHA-256 hash exists in the shared registry
 * @param {string} sha256Hash - SHA-256 hash of the binary
 * @param {string} workspaceId - Optional workspace ID to check if already mounted
 * @returns {Object} { exists, binaryId, packageName, version, mountPath, alreadyMounted } or { exists: false }
 */
async function checkHash(sha256Hash, workspaceId = null) {
  if (!sha256Hash) {
    throw new Error('SHA-256 hash is required');
  }

  try {
    const result = await db.query(
      `SELECT id, sha256_hash, package_name, version, mount_path, size_bytes
       FROM shared_binary_registry
       WHERE sha256_hash = $1`,
      [sha256Hash]
    );

    if (result.rows.length === 0) {
      return { exists: false };
    }

    const binary = result.rows[0];
    let alreadyMounted = false;

    // Check if already mounted in the given workspace
    if (workspaceId) {
      const mountCheck = await db.query(
        `SELECT id FROM workspace_binary_mounts
         WHERE workspace_id = $1 AND binary_id = $2`,
        [workspaceId, binary.id]
      );
      alreadyMounted = mountCheck.rows.length > 0;
    }

    log.info('[SharedPoolService] Hash check found match', {
      sha256Hash: sha256Hash.substring(0, 12) + '...',
      packageName: binary.package_name,
      alreadyMounted
    });

    return {
      exists: true,
      binaryId: binary.id,
      packageName: binary.package_name,
      version: binary.version,
      mountPath: binary.mount_path,
      sizeBytes: binary.size_bytes,
      alreadyMounted
    };
  } catch (error) {
    log.error('[SharedPoolService] Hash check failed', {
      sha256Hash: sha256Hash.substring(0, 12) + '...',
      error: error.message
    });
    throw error;
  }
}

/**
 * Register a new binary in the shared pool registry
 * @param {string} hash - SHA-256 hash of the binary
 * @param {string} s3Key - S3 object key where binary is stored
 * @param {string} packageName - Name of the package (e.g., 'blender')
 * @param {string} version - Version string (e.g., '3.6.0')
 * @param {number} sizeBytes - Size of the binary in bytes
 * @param {string} mountPath - Mount path in container (e.g., '/opt/shared/blender-3.6')
 * @param {string|number} workspaceId - ID of workspace that first registered this binary
 * @returns {Object} The registered binary record
 */
async function registerBinary(hash, s3Key, packageName, version, sizeBytes, mountPath, workspaceId) {
  if (!hash) throw new Error('SHA-256 hash is required');
  if (!s3Key) throw new Error('S3 key is required');
  if (!packageName) throw new Error('Package name is required');
  if (!sizeBytes) throw new Error('Size in bytes is required');
  if (!mountPath) throw new Error('Mount path is required');

  try {
    const result = await db.query(
      `INSERT INTO shared_binary_registry 
        (sha256_hash, s3_key, package_name, version, size_bytes, mount_path, first_registered_by, reference_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1)
       ON CONFLICT (sha256_hash) DO UPDATE SET
         updated_at = NOW()
       RETURNING *`,
      [hash, s3Key, packageName, version || null, sizeBytes, mountPath, workspaceId || null]
    );

    const binary = result.rows[0];

    log.info('[SharedPoolService] Binary registered', {
      binaryId: binary.id,
      packageName,
      version,
      sizeBytes,
      mountPath
    });

    return {
      id: binary.id,
      sha256Hash: binary.sha256_hash,
      s3Key: binary.s3_key,
      packageName: binary.package_name,
      version: binary.version,
      sizeBytes: binary.size_bytes,
      mountPath: binary.mount_path,
      referenceCount: binary.reference_count,
      createdAt: binary.created_at
    };
  } catch (error) {
    log.error('[SharedPoolService] Failed to register binary', {
      packageName, hash: hash.substring(0, 12) + '...', error: error.message
    });
    throw error;
  }
}

/**
 * Mount a shared binary into a workspace
 * Inserts into workspace_binary_mounts and increments reference_count
 * @param {string|number} workspaceId - Workspace ID
 * @param {string} binaryId - UUID of the binary in shared_binary_registry
 * @param {string|number} userId - User who initiated the mount
 * @returns {Object} Mount record
 */
async function mountBinary(workspaceId, binaryId, userId) {
  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!binaryId) throw new Error('Binary ID is required');

  try {
    // Get binary info for mount path
    const binaryResult = await db.query(
      `SELECT id, mount_path, package_name, version FROM shared_binary_registry WHERE id = $1`,
      [binaryId]
    );

    if (binaryResult.rows.length === 0) {
      throw new Error('Binary not found in shared registry');
    }

    const binary = binaryResult.rows[0];

    // Insert mount record (upsert to handle re-mounts)
    const mountResult = await db.query(
      `INSERT INTO workspace_binary_mounts (workspace_id, binary_id, mount_path, mounted_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (workspace_id, binary_id) DO UPDATE SET
         mounted_at = NOW(),
         mounted_by = $4
       RETURNING *`,
      [workspaceId, binaryId, binary.mount_path, userId || null]
    );

    // Increment reference count in shared registry
    await db.query(
      `UPDATE shared_binary_registry
       SET reference_count = reference_count + 1, updated_at = NOW()
       WHERE id = $1`,
      [binaryId]
    );

    log.info('[SharedPoolService] Binary mounted', {
      workspaceId,
      binaryId,
      packageName: binary.package_name,
      mountPath: binary.mount_path
    });

    return {
      id: mountResult.rows[0].id,
      workspaceId: mountResult.rows[0].workspace_id,
      binaryId: mountResult.rows[0].binary_id,
      mountPath: mountResult.rows[0].mount_path,
      mountedAt: mountResult.rows[0].mounted_at,
      packageName: binary.package_name,
      version: binary.version
    };
  } catch (error) {
    log.error('[SharedPoolService] Failed to mount binary', {
      workspaceId, binaryId, error: error.message
    });
    throw error;
  }
}

/**
 * Unmount a binary from a workspace
 * Removes from workspace_binary_mounts and decrements reference_count
 * @param {string|number} workspaceId - Workspace ID
 * @param {string} binaryId - UUID of the binary
 * @returns {Object} { success: true }
 */
async function unmountBinary(workspaceId, binaryId) {
  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!binaryId) throw new Error('Binary ID is required');

  try {
    // Delete mount record
    const deleteResult = await db.query(
      `DELETE FROM workspace_binary_mounts
       WHERE workspace_id = $1 AND binary_id = $2
       RETURNING *`,
      [workspaceId, binaryId]
    );

    if (deleteResult.rowCount === 0) {
      throw new Error('Binary is not mounted in this workspace');
    }

    // Decrement reference count (minimum 0)
    await db.query(
      `UPDATE shared_binary_registry
       SET reference_count = GREATEST(reference_count - 1, 0), updated_at = NOW()
       WHERE id = $1`,
      [binaryId]
    );

    log.info('[SharedPoolService] Binary unmounted', { workspaceId, binaryId });

    return { success: true };
  } catch (error) {
    log.error('[SharedPoolService] Failed to unmount binary', {
      workspaceId, binaryId, error: error.message
    });
    throw error;
  }
}

/**
 * List all mounted binaries for a workspace with package info
 * @param {string|number} workspaceId - Workspace ID
 * @returns {Array} List of mounted binaries with details
 */
async function listMounts(workspaceId) {
  if (!workspaceId) throw new Error('Workspace ID is required');

  try {
    const result = await db.query(
      `SELECT 
        wbm.id AS mount_id,
        wbm.workspace_id,
        wbm.binary_id,
        wbm.mount_path,
        wbm.mounted_at,
        wbm.mounted_by,
        sbr.sha256_hash,
        sbr.package_name,
        sbr.version,
        sbr.size_bytes,
        sbr.architecture,
        sbr.install_type,
        sbr.reference_count
       FROM workspace_binary_mounts wbm
       JOIN shared_binary_registry sbr ON sbr.id = wbm.binary_id
       WHERE wbm.workspace_id = $1
       ORDER BY wbm.mounted_at DESC`,
      [workspaceId]
    );

    return result.rows.map(row => ({
      mountId: row.mount_id,
      workspaceId: row.workspace_id,
      binaryId: row.binary_id,
      mountPath: row.mount_path,
      mountedAt: row.mounted_at,
      mountedBy: row.mounted_by,
      sha256Hash: row.sha256_hash,
      packageName: row.package_name,
      version: row.version,
      sizeBytes: row.size_bytes,
      architecture: row.architecture,
      installType: row.install_type,
      referenceCount: row.reference_count
    }));
  } catch (error) {
    log.error('[SharedPoolService] Failed to list mounts', {
      workspaceId, error: error.message
    });
    throw error;
  }
}

/**
 * Generate a presigned URL for uploading a binary to the shared pool S3 bucket
 * @param {string} s3Key - The S3 key for the binary
 * @param {string} contentType - MIME type of the binary
 * @returns {string} Presigned upload URL
 */
async function generateUploadUrl(s3Key, contentType = 'application/octet-stream') {
  const command = new PutObjectCommand({
    Bucket: SHARED_POOL_BUCKET,
    Key: s3Key,
    ContentType: contentType
  });

  const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 900 });
  return uploadUrl;
}

module.exports = {
  checkHash,
  registerBinary,
  mountBinary,
  unmountBinary,
  listMounts,
  generateUploadUrl
};
