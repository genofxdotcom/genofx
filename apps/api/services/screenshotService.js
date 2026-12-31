/**
 * Screenshot Management Service for GenofX Apps
 * Handles upload, validation, storage, and management of app screenshots
 * 
 * Constraints:
 * - Maximum 5 screenshots per app
 * - Maximum 5MB per screenshot
 * - Supported formats: PNG, JPG, JPEG, WebP, SVG
 * - Recommended dimensions: 1200x600px (16:9)
 */

const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { log } = require('../utils/logger');

class ScreenshotService {
  constructor() {
    this.s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' });
    this.bucket = process.env.SCREENSHOTS_BUCKET || 'genofx-app-screenshots';
    this.cloudFrontDomain = process.env.CLOUDFRONT_DOMAIN || '';
    this.maxSize = 5 * 1024 * 1024; // 5MB
    this.maxPerApp = 5;
    this.allowedFormats = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
    this.allowedExtensions = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  }

  /**
   * Validate screenshot file
   * @param {Buffer} fileBuffer - File buffer
   * @param {string} mimetype - File mime type
   * @returns {Object} Validation result
   */
  validateScreenshot(fileBuffer, mimetype) {
    const errors = [];

    // Check MIME type
    if (!this.allowedFormats.includes(mimetype)) {
      errors.push(`Unsupported format. Allowed: PNG, JPG, JPEG, WebP, SVG`);
    }

    // Check file size
    if (fileBuffer.length > this.maxSize) {
      errors.push(`File too large. Max 5MB, got ${(fileBuffer.length / 1024 / 1024).toFixed(2)}MB`);
    }

    return {
      valid: errors.length === 0,
      errors,
      metadata: {
        size: fileBuffer.length,
        format: mimetype.split('/')[1],
      },
    };
  }

  /**
   * Upload screenshot to S3
   * @param {string} appId - App ID
   * @param {Buffer} fileBuffer - File buffer
   * @param {string} mimetype - File MIME type
   * @param {string} userId - User ID uploading the screenshot
   * @returns {Object} Screenshot metadata
   */
  async uploadToS3(appId, fileBuffer, mimetype, userId) {
    // Validate
    const validation = this.validateScreenshot(fileBuffer, mimetype);
    if (!validation.valid) {
      throw new Error(`Screenshot validation failed: ${validation.errors.join(', ')}`);
    }

    // Generate unique ID
    const screenshotId = crypto.randomUUID();
    const extension = this._getExtension(mimetype);

    // S3 paths
    const mainKey = `${appId}/screenshot-${screenshotId}.${extension}`;
    const thumbKey = `${appId}/screenshot-${screenshotId}-thumb.${extension}`;

    try {
      // Upload main image
      await this.s3.send(new PutObjectCommand({
        Bucket: this.bucket,
        Key: mainKey,
        Body: fileBuffer,
        ContentType: mimetype,
        Metadata: {
          appId,
          screenshotId,
          uploadedBy: userId,
          uploadedAt: new Date().toISOString(),
        },
      }));

      log.info('Screenshot uploaded to S3', {
        appId,
        screenshotId,
        key: mainKey,
        size: fileBuffer.length,
      });

      return {
        id: screenshotId,
        screenshotUrl: this._getS3Url(mainKey),
        thumbnailUrl: this._getS3Url(thumbKey),
        fileSize: fileBuffer.length,
        mimeType: mimetype,
      };
    } catch (error) {
      log.error('S3 upload failed', {
        appId,
        screenshotId,
        error: error.message,
      });
      throw new Error(`Failed to upload screenshot to S3: ${error.message}`);
    }
  }

  /**
   * Delete screenshot from S3
   * @param {string} screenshotUrl - Screenshot URL
   * @param {string} thumbnailUrl - Thumbnail URL
   */
  async deleteFromS3(screenshotUrl, thumbnailUrl) {
    try {
      const mainKey = this._extractS3Key(screenshotUrl);
      const thumbKey = this._extractS3Key(thumbnailUrl);

      // Delete main image
      if (mainKey) {
        await this.s3.send(new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: mainKey,
        }));
      }

      // Delete thumbnail
      if (thumbKey) {
        await this.s3.send(new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: thumbKey,
        }));
      }

      log.info('Screenshots deleted from S3', { mainKey, thumbKey });
    } catch (error) {
      log.error('S3 delete failed', { error: error.message });
      throw new Error(`Failed to delete screenshot from S3: ${error.message}`);
    }
  }

  /**
   * Get S3 URL for a key
   * @param {string} key - S3 key
   * @returns {string} Full URL
   */
  _getS3Url(key) {
    if (this.cloudFrontDomain) {
      return `https://${this.cloudFrontDomain}/${key}`;
    }
    return `https://${this.bucket}.s3.amazonaws.com/${key}`;
  }

  /**
   * Extract S3 key from URL
   * @param {string} url - S3 URL
   * @returns {string} S3 key
   */
  _extractS3Key(url) {
    if (!url) return null;
    
    // Handle CloudFront URLs
    if (url.includes(this.cloudFrontDomain)) {
      return url.replace(`https://${this.cloudFrontDomain}/`, '');
    }
    
    // Handle S3 URLs
    if (url.includes('.s3.amazonaws.com')) {
      return url.split('.s3.amazonaws.com/')[1];
    }
    
    return null;
  }

  /**
   * Get file extension from MIME type
   * @param {string} mimetype - MIME type
   * @returns {string} File extension
   */
  _getExtension(mimetype) {
    const map = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/svg+xml': 'svg',
    };
    return map[mimetype] || 'jpg';
  }

  /**
   * Validate screenshot limit for app
   * @param {number} currentCount - Current screenshot count
   * @returns {Object} Validation result
   */
  validateScreenshotLimit(currentCount) {
    return {
      valid: currentCount < this.maxPerApp,
      current: currentCount,
      max: this.maxPerApp,
      remaining: this.maxPerApp - currentCount,
    };
  }

  /**
   * Validate display order
   * @param {number} displayOrder - Display order
   * @returns {boolean} Is valid
   */
  validateDisplayOrder(displayOrder) {
    return displayOrder >= 1 && displayOrder <= this.maxPerApp;
  }
}

module.exports = new ScreenshotService();
