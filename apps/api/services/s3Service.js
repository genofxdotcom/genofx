const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { dynamo, TABLE_NAME } = require('../config/db');
const { PutCommand, GetCommand, QueryCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const { v4: uuidv4 } = require('uuid');

// Initialize S3 Client
const s3Client = new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
});

const BUCKET_NAME = process.env.S3_BUCKET_NAME || 'genofx-user-files';

/**
 * Generate a presigned URL for uploading a file to S3
 * @param {string} userId - Owner of the file
 * @param {string} filename - Original filename
 * @param {string} mimeType - File MIME type
 * @param {number} size - File size in bytes
 * @returns {Object} - { uploadUrl, fileId, fileKey }
 */
exports.generateUploadUrl = async (userId, filename, mimeType, size) => {
    const fileId = uuidv4();
    const ext = filename.split('.').pop();
    const sanitizedFilename = `${fileId}.${ext}`;
    const fileKey = `${userId}/${sanitizedFilename}`;

    // Check size limits based on user plan (default: 100MB for now)
    const maxSize = parseInt(process.env.MAX_FILE_SIZE || '104857600'); // 100MB
    if (size > maxSize) {
        throw new Error(`File size exceeds limit of ${maxSize / 1024 / 1024}MB`);
    }

    // Create S3 PutObject command
    const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: fileKey,
        ContentType: mimeType,
        Metadata: {
            'user-id': userId,
            'file-id': fileId,
            'original-filename': filename
        }
    });

    // Generate presigned URL (15 minutes expiry)
    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 900 });

    return {
        uploadUrl,
        fileId,
        fileKey,
        filename: sanitizedFilename
    };
};

/**
 * Generate a presigned URL for downloading a file from S3
 * @param {string} fileKey - S3 object key
 * @returns {string} - Presigned download URL
 */
exports.generateDownloadUrl = async (fileKey) => {
    const command = new GetObjectCommand({
        Bucket: BUCKET_NAME,
        Key: fileKey
    });

    // Generate presigned URL (1 hour expiry)
    const downloadUrl = await getSignedUrl(s3Client, command, { expiresIn: 3600 });
    return downloadUrl;
};

/**
 * Delete an object from S3 by key
 * @param {string} fileKey - S3 object key
 * @param {string} bucketName - S3 bucket name
 */
exports.deleteObjectByKey = async (fileKey, bucketName = BUCKET_NAME) => {
    const deleteCommand = new DeleteObjectCommand({
        Bucket: bucketName,
        Key: fileKey
    });

    await s3Client.send(deleteCommand);
    return true;
};

/**
 * Save file metadata to database after successful upload
 * @param {string} userId - Owner of the file
 * @param {Object} fileData - File metadata
 * @returns {Object} - Saved file metadata
 */
exports.saveFileMetadata = async (userId, fileData) => {
    const now = new Date().toISOString();

    const item = {
        PK: `USER#${userId}`,
        SK: `FILE#${fileData.fileId}`,
        EntityType: 'File',
        id: fileData.fileId,
        file_key: fileData.fileKey,
        filename: fileData.filename,
        original_filename: fileData.originalFilename,
        size: fileData.size,
        mime_type: fileData.mimeType,
        table_id: fileData.tableId || null,
        uploaded_at: now,
        user_id: userId
    };

    await dynamo.send(new PutCommand({
        TableName: TABLE_NAME,
        Item: item
    }));

    return item;
};

/**
 * Get file metadata from database
 * @param {string} userId - Owner of the file
 * @param {string} fileId - File ID
 * @returns {Object} - File metadata
 */
exports.getFileMetadata = async (userId, fileId) => {
    const result = await dynamo.send(new GetCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${userId}`,
            SK: `FILE#${fileId}`
        }
    }));

    return result.Item;
};

/**
 * List all files for a user
 * @param {string} userId - Owner of the files
 * @returns {Array} - List of file metadata
 */
exports.listFiles = async (userId) => {
    const result = await dynamo.send(new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
        ExpressionAttributeValues: {
            ':pk': `USER#${userId}`,
            ':sk': 'FILE#'
        }
    }));

    return result.Items || [];
};

/**
 * Delete a file from S3 and database
 * @param {string} userId - Owner of the file
 * @param {string} fileId - File ID
 * @returns {boolean} - Success status
 */
exports.deleteFile = async (userId, fileId) => {
    // Get file metadata first
    const fileMetadata = await exports.getFileMetadata(userId, fileId);

    if (!fileMetadata) {
        throw new Error('File not found');
    }

    // Delete from S3
    const deleteCommand = new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: fileMetadata.file_key
    });

    await s3Client.send(deleteCommand);

    // Delete metadata from database
    await dynamo.send(new DeleteCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${userId}`,
            SK: `FILE#${fileId}`
        }
    }));

    return true;
};
