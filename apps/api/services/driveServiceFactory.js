/**
 * Drive Service Factory
 * Returns the real S3 service or the in-memory stub based on environment.
 * 
 * When AWS_ACCESS_KEY_ID is set → uses real S3 (driveS3Service)
 * When AWS_ACCESS_KEY_ID is NOT set → uses in-memory stub (driveS3Stub)
 * 
 * Usage:
 *   const driveService = require('./driveServiceFactory');
 *   const result = await driveService.listObjects(userId, '/');
 */

const { log } = require('../utils/logger');

let service;

/**
 * Create and return the appropriate drive service based on environment.
 * @returns {object} Drive service with listObjects, uploadFile, createFolder, deleteObject, buildUserPrefix, isPathWithinUserPrefix
 */
function createDriveService() {
  if (process.env.AWS_ACCESS_KEY_ID) {
    log.info('[DriveFactory] Using REAL S3 service (AWS credentials detected)');
    return require('./driveS3Service');
  }

  log.info('[DriveFactory] Using STUB S3 service (no AWS credentials — local development mode)');
  const { createStubS3Service } = require('./driveS3Stub');
  return createStubS3Service();
}

// Singleton — initialize once on first require
if (!service) {
  service = createDriveService();
}

module.exports = service;
