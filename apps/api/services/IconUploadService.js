const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const crypto = require('crypto');
const { log } = require('../utils/logger');

class IconUploadService {
  constructor() {
    this.s3Client = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
    this.bucket = process.env.GENOFX_S3_BUCKET || 'genofx-apps';
    this.iconPrefix = 'icons';
    this.maxUploadSize = parseInt(process.env.ICON_MAX_SIZE_MB || '2') * 1024 * 1024;
  }

  /**
   * Get presigned URL for uploading an icon
   * @param {string} appId - App ID
   * @param {string} fileName - Original filename
   * @param {string} mimeType - MIME type (image/svg+xml, image/png, etc.)
   * @param {string} version - Optional version string
   * @returns {Promise<{url: string, key: string, expiresIn: number}>}
   */
  async getPresignedUploadUrl(appId, fileName, mimeType, version = 'latest') {
    try {
      // Validate file type
      const allowedTypes = ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp'];
      if (!allowedTypes.includes(mimeType)) {
        throw new Error(`Unsupported MIME type: ${mimeType}. Allowed: ${allowedTypes.join(', ')}`);
      }

      // Normalize app ID
      const normalizedAppId = this.normalizeAppId(appId);
      const ext = this.getFileExtension(mimeType);
      const hash = crypto.randomBytes(8).toString('hex');
      const s3Key = `${this.iconPrefix}/${normalizedAppId}/${version}/icon-${hash}.${ext}`;

      // Create presigned PUT URL
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: s3Key,
        ContentType: mimeType,
        Metadata: {
          appId: normalizedAppId,
          version: version,
          uploadedAt: new Date().toISOString(),
        },
      });

      const presignedUrl = await getSignedUrl(this.s3Client, command, { expiresIn: 3600 });

      log.info('Icon presigned URL generated', {
        appId: normalizedAppId,
        s3Key,
        mimeType,
        expiresIn: 3600,
      });

      return {
        url: presignedUrl,
        key: s3Key,
        expiresIn: 3600,
        bucket: this.bucket,
      };
    } catch (error) {
      log.error('Failed to generate presigned URL', {
        appId,
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }

  /**
   * Finalize icon upload after S3 PUT completes
   * @param {string} appId - App ID
   * @param {string} s3Key - S3 object key from upload
   * @param {number} fileSize - File size in bytes
   * @param {string} mimeType - MIME type
   * @returns {Promise<{iconUrl: string, iconMeta: object}>}
   */
  async finalizeIconUpload(appId, s3Key, fileSize, mimeType, version = 'latest') {
    try {
      const normalizedAppId = this.normalizeAppId(appId);
      const isSvg = mimeType === 'image/svg+xml';

      // Compute public URL
      const iconUrl = `https://${this.bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${s3Key}`;

      // Create metadata
      const iconMeta = {
        s3Key,
        bucket: this.bucket,
        mimeType,
        fileSize,
        isSvg,
        uploadedAt: new Date().toISOString(),
        variants: isSvg ? {} : await this.generateVariants(fileSize), // Will be populated by Lambda
        hash: crypto.createHash('md5').update(s3Key).digest('hex'),
      };

      log.info('Icon upload finalized', {
        appId: normalizedAppId,
        s3Key,
        iconUrl,
        fileSize,
        isSvg,
      });

      return {
        iconUrl,
        iconMeta,
      };
    } catch (error) {
      log.error('Failed to finalize icon upload', {
        appId,
        s3Key,
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }

  /**
   * Compute which variants to generate based on file size
   */
  generateVariants(fileSize) {
    const sizeKb = fileSize / 1024;
    return {
      light: sizeKb <= 200, // <= 200KB: generate 128, 64
      medium: sizeKb > 200 && sizeKb <= 1024, // 200KB-1MB: generate 256, 128, 64
      heavy: sizeKb > 1024, // > 1MB: generate 512, 256, 128, 64
    };
  }

  /**
   * Normalize app ID (lowercase, alphanumeric + hyphens)
   */
  normalizeAppId(appId) {
    return appId
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  /**
   * Get file extension from MIME type
   */
  getFileExtension(mimeType) {
    const map = {
      'image/svg+xml': 'svg',
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
    };
    return map[mimeType] || 'png';
  }

  /**
   * Validate file size
   */
  validateFileSize(fileSize) {
    if (fileSize > this.maxUploadSize) {
      throw new Error(
        `File size exceeds limit. Max: ${Math.floor(this.maxUploadSize / 1024 / 1024)}MB, got: ${Math.floor(fileSize / 1024 / 1024)}MB`
      );
    }
    return true;
  }
}

module.exports = new IconUploadService();
