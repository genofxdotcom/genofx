/**
 * Drive S3 Service
 * Real S3 implementation for user file management operations.
 * Scoped to per-user prefix: users/{userId}/files/
 * Bucket: genofx-userdata (ap-south-1)
 */

const { S3Client, ListObjectsV2Command, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { log } = require('../utils/logger');

const BUCKET = process.env.S3_USERDATA_BUCKET || 'genofx-userdata';
const REGION = process.env.S3_REGION || 'ap-south-1';

const s3Client = new S3Client({
  region: REGION,
  ...(process.env.AWS_ACCESS_KEY_ID && {
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  }),
});

/**
 * Build the full S3 key prefix for a user at a given relative path.
 * @param {string} userId
 * @param {string} relativePath - path relative to user root (e.g., "/documents/report.pdf" or "/")
 * @returns {string} Full S3 key (prefix or object key)
 */
function buildUserPrefix(userId, relativePath = '/') {
  const base = `users/${userId}/files`;
  // Strip leading/trailing slashes and normalize
  const normalized = relativePath
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\/+/g, '/');
  return normalized ? `${base}/${normalized}` : `${base}/`;
}

/**
 * Validate that a given path resolves within the user's prefix (no traversal).
 * @param {string} userId
 * @param {string} path
 * @returns {boolean}
 */
function isPathWithinUserPrefix(userId, path) {
  // Reject any path containing '..' sequences (directory traversal)
  if (path.includes('..')) {
    return false;
  }

  // Reject null bytes or other control characters
  if (/[\x00-\x1f]/.test(path)) {
    return false;
  }

  const resolved = buildUserPrefix(userId, path);
  const userRoot = `users/${userId}/files/`;

  // The resolved key must start with the user's root prefix
  return resolved.startsWith(userRoot) || resolved === `users/${userId}/files/`;
}

/**
 * List objects at a given path within the user's S3 prefix.
 * Uses delimiter "/" to simulate folder structure.
 * @param {string} userId
 * @param {string} path - relative folder path
 * @returns {Promise<{files: Array, folders: Array}>}
 */
async function listObjects(userId, path = '/') {
  const prefix = buildUserPrefix(userId, path);
  // Ensure prefix ends with / for listing
  const listPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;

  log.debug('DriveS3: listObjects', { userId, path, prefix: listPrefix });

  try {
    const command = new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: listPrefix,
      Delimiter: '/',
    });

    const response = await s3Client.send(command);

    const files = (response.Contents || [])
      .filter((obj) => obj.Key !== listPrefix) // Exclude the prefix itself
      .map((obj) => ({
        name: obj.Key.replace(listPrefix, ''),
        size: obj.Size,
        lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
        type: 'file',
      }));

    const folders = (response.CommonPrefixes || []).map((prefix) => ({
      name: prefix.Prefix.replace(listPrefix, '').replace(/\/$/, ''),
      size: 0,
      lastModified: null,
      type: 'folder',
    }));

    return { files, folders };
  } catch (error) {
    log.error('DriveS3: listObjects error', { userId, path, error: error.message });
    throw error;
  }
}

/**
 * Upload a file to the user's S3 prefix.
 * @param {string} userId
 * @param {string} path - target relative path including filename (e.g., "/documents/report.pdf")
 * @param {Buffer|Stream} body - file content
 * @param {string} contentType - MIME type
 * @returns {Promise<{key: string, size: number}>}
 */
async function uploadFile(userId, path, body, contentType) {
  const key = buildUserPrefix(userId, path);

  log.debug('DriveS3: uploadFile', { userId, path, key, contentType });

  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
    });

    await s3Client.send(command);

    const size = Buffer.isBuffer(body) ? body.length : 0;

    return { key, size };
  } catch (error) {
    log.error('DriveS3: uploadFile error', { userId, path, error: error.message });
    throw error;
  }
}

/**
 * Create a folder (empty object with trailing /).
 * @param {string} userId
 * @param {string} folderPath - relative folder path (e.g., "/documents/reports")
 * @returns {Promise<{key: string}>}
 */
async function createFolder(userId, folderPath) {
  let key = buildUserPrefix(userId, folderPath);
  // Ensure key ends with / to represent a folder
  if (!key.endsWith('/')) {
    key = `${key}/`;
  }

  log.debug('DriveS3: createFolder', { userId, folderPath, key });

  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: Buffer.alloc(0),
      ContentType: 'application/x-directory',
    });

    await s3Client.send(command);

    return { key };
  } catch (error) {
    log.error('DriveS3: createFolder error', { userId, folderPath, error: error.message });
    throw error;
  }
}

/**
 * Delete an object from the user's prefix.
 * @param {string} userId
 * @param {string} path - relative object path
 * @returns {Promise<{deleted: boolean}>}
 */
async function deleteObject(userId, path) {
  const key = buildUserPrefix(userId, path);

  log.debug('DriveS3: deleteObject', { userId, path, key });

  try {
    const command = new DeleteObjectCommand({
      Bucket: BUCKET,
      Key: key,
    });

    await s3Client.send(command);

    return { deleted: true };
  } catch (error) {
    log.error('DriveS3: deleteObject error', { userId, path, error: error.message });
    throw error;
  }
}

module.exports = {
  buildUserPrefix,
  isPathWithinUserPrefix,
  listObjects,
  uploadFile,
  createFolder,
  deleteObject,
  // Exported for testing
  BUCKET,
  REGION,
};
