/**
 * Folder Upload Service
 * 
 * Handles ZIP archive uploads for app publishing.
 * Validates manifest and SDK dependency, extracts metadata, stores in S3.
 * 
 * Validates: Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7
 */

const fs = require('fs');
const path = require('path');
const unzipper = require('unzipper');
const AWS = require('aws-sdk');
const { v4: uuidv4 } = require('uuid');

const s3 = new AWS.S3({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION || 'us-east-1',
});

const MAX_ARCHIVE_SIZE = 50 * 1024 * 1024; // 50MB

/**
 * Validate ZIP archive for required files
 * Returns: { valid: boolean, errors: string[], manifest?: object, packageJson?: object }
 */
async function validateArchive(zipBuffer) {
  const errors = [];
  let manifest = null;
  let packageJson = null;

  try {
    const files = {};
    
    // Extract and collect files
    await new Promise((resolve, reject) => {
      const stream = unzipper.Parse();
      
      stream.on('entry', (entry) => {
        const fileName = entry.path;
        
        if (fileName === 'app.manifest.json' || fileName === 'manifest.json') {
          let data = '';
          entry.on('data', chunk => data += chunk);
          entry.on('end', () => {
            try {
              manifest = JSON.parse(data);
              files.manifest = true;
            } catch (e) {
              errors.push('app.manifest.json is not valid JSON');
            }
          });
        } else if (fileName === 'package.json') {
          let data = '';
          entry.on('data', chunk => data += chunk);
          entry.on('end', () => {
            try {
              packageJson = JSON.parse(data);
              files.packageJson = true;
            } catch (e) {
              errors.push('package.json is not valid JSON');
            }
          });
        } else {
          entry.autodrain();
        }
      });
      
      stream.on('error', reject);
      stream.on('end', resolve);
      
      stream.write(zipBuffer);
      stream.end();
    });

    // Validate required files
    if (!files.manifest) {
      errors.push('Archive must contain app.manifest.json at the root level');
    }
    
    if (!files.packageJson) {
      errors.push('Archive must contain package.json at the root level');
    }

    // Validate SDK dependency
    if (packageJson) {
      const deps = {
        ...(packageJson.dependencies || {}),
        ...(packageJson.devDependencies || {}),
      };
      
      if (!deps['@genofx/sdk']) {
        errors.push('package.json must include @genofx/sdk as a dependency');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      manifest,
      packageJson,
    };
  } catch (error) {
    console.error('[FolderUploadService] Archive validation error:', error);
    return {
      valid: false,
      errors: [error.message || 'Failed to validate archive'],
    };
  }
}

/**
 * Extract metadata from manifest
 * Returns: { name, description, icon, permissions, version }
 */
function extractMetadata(manifest) {
  if (!manifest) return null;

  return {
    name: manifest.name || 'Untitled App',
    description: manifest.description || '',
    icon: manifest.icon || null,
    permissions: Array.isArray(manifest.permissions) ? manifest.permissions : [],
    version: manifest.version || '1.0.0',
    category: manifest.category || 'Utilities',
  };
}

/**
 * Upload archive to S3
 * Returns: { s3Key, s3Url }
 */
async function uploadToS3(zipBuffer, appId) {
  const s3Key = `app-uploads/${appId}/${uuidv4()}.zip`;
  
  try {
    await s3.putObject({
      Bucket: process.env.AWS_S3_BUCKET || 'genofx-apps',
      Key: s3Key,
      Body: zipBuffer,
      ContentType: 'application/zip',
      Metadata: {
        appId,
        uploadedAt: new Date().toISOString(),
      },
    }).promise();

    const s3Url = `https://${process.env.AWS_S3_BUCKET || 'genofx-apps'}.s3.amazonaws.com/${s3Key}`;
    
    return { s3Key, s3Url };
  } catch (error) {
    console.error('[FolderUploadService] S3 upload error:', error);
    throw new Error('Failed to upload archive to storage');
  }
}

/**
 * Process folder upload
 * Validates, extracts metadata, uploads to S3
 * 
 * Returns: { valid: boolean, errors: string[], metadata?: object, s3Url?: string }
 */
async function processFolderUpload(zipBuffer, appId) {
  // Validate size
  if (zipBuffer.length > MAX_ARCHIVE_SIZE) {
    return {
      valid: false,
      errors: [`Archive exceeds maximum size of 50MB (${(zipBuffer.length / 1024 / 1024).toFixed(2)}MB)`],
    };
  }

  // Validate archive contents
  const validation = await validateArchive(zipBuffer);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.errors,
    };
  }

  // Extract metadata
  const metadata = extractMetadata(validation.manifest);

  // Upload to S3
  const { s3Url } = await uploadToS3(zipBuffer, appId);

  return {
    valid: true,
    errors: [],
    metadata,
    s3Url,
  };
}

module.exports = {
  validateArchive,
  extractMetadata,
  uploadToS3,
  processFolderUpload,
  MAX_ARCHIVE_SIZE,
};
