/**
 * Drive S3 Stub Service
 * In-memory Map-based implementation for local development.
 * Used when AWS_ACCESS_KEY_ID is not set.
 * Mirrors the driveS3Service interface with realistic mock behavior.
 */

const { log } = require('../utils/logger');

/**
 * Build the full S3 key prefix for a user at a given relative path.
 * (Same logic as the real service — shared via factory)
 * @param {string} userId
 * @param {string} relativePath
 * @returns {string}
 */
function buildUserPrefix(userId, relativePath = '/') {
  const base = `users/${userId}/files`;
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
  if (path.includes('..')) {
    return false;
  }
  if (/[\x00-\x1f]/.test(path)) {
    return false;
  }
  const resolved = buildUserPrefix(userId, path);
  const userRoot = `users/${userId}/files/`;
  return resolved.startsWith(userRoot) || resolved === `users/${userId}/files/`;
}

/**
 * Create an in-memory stub S3 service.
 * Files are stored in a Map keyed by full S3 key.
 * @returns {object} Service matching driveS3Service interface
 */
function createStubS3Service() {
  // In-memory store: key → { body, contentType, lastModified, size }
  const store = new Map();

  /**
   * List objects at a given path within the user's S3 prefix.
   * Simulates S3 ListObjectsV2 with delimiter "/".
   */
  async function listObjects(userId, path = '/') {
    const prefix = buildUserPrefix(userId, path);
    const listPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;

    log.debug('[S3 STUB] listObjects', { userId, path, prefix: listPrefix });

    const files = [];
    const folders = new Set();

    for (const [key, value] of store.entries()) {
      // Only consider keys under this prefix
      if (!key.startsWith(listPrefix)) continue;

      // Get the relative part after the prefix
      const relative = key.slice(listPrefix.length);
      if (!relative) continue;

      // Check if this is a direct child or nested
      const slashIndex = relative.indexOf('/');

      if (slashIndex === -1) {
        // Direct child file (no trailing slash)
        files.push({
          name: relative,
          size: value.size || 0,
          lastModified: value.lastModified ? value.lastModified.toISOString() : new Date().toISOString(),
          type: 'file',
        });
      } else if (slashIndex === relative.length - 1) {
        // This is a folder marker (key ends with /)
        const folderName = relative.slice(0, slashIndex);
        folders.add(folderName);
      } else {
        // Nested item — extract the immediate subfolder
        const folderName = relative.slice(0, slashIndex);
        folders.add(folderName);
      }
    }

    const folderList = Array.from(folders).map((name) => ({
      name,
      size: 0,
      lastModified: null,
      type: 'folder',
    }));

    return { files, folders: folderList };
  }

  /**
   * Upload a file to the in-memory store.
   */
  async function uploadFile(userId, path, body, contentType) {
    const key = buildUserPrefix(userId, path);
    const size = Buffer.isBuffer(body) ? body.length : (body ? body.length : 0);

    log.debug('[S3 STUB] uploadFile', { userId, path, key, contentType, size });

    store.set(key, {
      body: Buffer.isBuffer(body) ? body : Buffer.from(body || ''),
      contentType,
      lastModified: new Date(),
      size,
    });

    return { key, size };
  }

  /**
   * Create a folder (empty object with trailing /).
   */
  async function createFolder(userId, folderPath) {
    let key = buildUserPrefix(userId, folderPath);
    if (!key.endsWith('/')) {
      key = `${key}/`;
    }

    log.debug('[S3 STUB] createFolder', { userId, folderPath, key });

    store.set(key, {
      body: Buffer.alloc(0),
      contentType: 'application/x-directory',
      lastModified: new Date(),
      size: 0,
    });

    return { key };
  }

  /**
   * Delete an object from the in-memory store.
   */
  async function deleteObject(userId, path) {
    const key = buildUserPrefix(userId, path);

    log.debug('[S3 STUB] deleteObject', { userId, path, key });

    store.delete(key);

    return { deleted: true };
  }

  return {
    listObjects,
    uploadFile,
    createFolder,
    deleteObject,
    buildUserPrefix,
    isPathWithinUserPrefix,
    // Expose store for testing purposes
    _store: store,
    _isStub: true,
  };
}

module.exports = {
  createStubS3Service,
  buildUserPrefix,
  isPathWithinUserPrefix,
};
