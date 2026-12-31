const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const s3Service = require('../services/s3Service');

// All file routes require authentication
router.use(authMiddleware);

/**
 * Request a presigned URL for uploading a file
 * POST /api/files/upload-url
 * Body: { filename, mimeType, size, tableId? }
 */
router.post('/upload-url', async (req, res) => {
    try {
        const { filename, mimeType, size } = req.body;
        const userId = req.user.id;

        if (!filename || !mimeType || !size) {
            return res.status(400).json({
                error: 'Missing required fields: filename, mimeType, size'
            });
        }

        // Validate file type (whitelist)
        const allowedTypes = [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp',
            'application/pdf',
            'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'text/plain', 'text/csv',
            'video/mp4', 'video/webm',
            'audio/mpeg', 'audio/wav'
        ];

        if (!allowedTypes.includes(mimeType)) {
            return res.status(400).json({
                error: 'File type not allowed',
                allowedTypes
            });
        }

        const result = await s3Service.generateUploadUrl(
            userId,
            filename,
            mimeType,
            parseInt(size)
        );

        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('[Files] Upload URL error:', error);
        res.status(500).json({
            error: error.message || 'Failed to generate upload URL'
        });
    }
});

/**
 * Save file metadata after successful upload
 * POST /api/files
 * Body: { fileId, fileKey, filename, originalFilename, size, mimeType, tableId? }
 */
router.post('/', async (req, res) => {
    try {
        const userId = req.user.id;
        const fileData = req.body;

        if (!fileData.fileId || !fileData.fileKey || !fileData.filename) {
            return res.status(400).json({
                error: 'Missing required fields'
            });
        }

        const metadata = await s3Service.saveFileMetadata(userId, fileData);

        res.status(201).json({
            success: true,
            file: metadata
        });
    } catch (error) {
        console.error('[Files] Save metadata error:', error);
        res.status(500).json({ error: 'Failed to save file metadata' });
    }
});

/**
 * Get file metadata and download URL
 * GET /api/files/:fileId
 */
router.get('/:fileId', async (req, res) => {
    try {
        const userId = req.user.id;
        const { fileId } = req.params;

        const metadata = await s3Service.getFileMetadata(userId, fileId);

        if (!metadata) {
            return res.status(404).json({ error: 'File not found' });
        }

        // Generate download URL
        const downloadUrl = await s3Service.generateDownloadUrl(metadata.file_key);

        res.json({
            success: true,
            file: {
                ...metadata,
                downloadUrl
            }
        });
    } catch (error) {
        console.error('[Files] Get file error:', error);
        res.status(500).json({ error: 'Failed to get file' });
    }
});

/**
 * List all files for the authenticated user
 * GET /api/files
 */
router.get('/', async (req, res) => {
    try {
        const userId = req.user.id;
        const files = await s3Service.listFiles(userId);

        res.json({
            success: true,
            count: files.length,
            files
        });
    } catch (error) {
        console.error('[Files] List files error:', error);
        res.status(500).json({ error: 'Failed to list files' });
    }
});

/**
 * Delete a file
 * DELETE /api/files/:fileId
 */
router.delete('/:fileId', async (req, res) => {
    try {
        const userId = req.user.id;
        const { fileId } = req.params;

        await s3Service.deleteFile(userId, fileId);

        res.json({
            success: true,
            message: 'File deleted successfully'
        });
    } catch (error) {
        console.error('[Files] Delete file error:', error);
        res.status(500).json({ error: 'Failed to delete file' });
    }
});

module.exports = router;
