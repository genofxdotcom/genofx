/**
 * Frame Asset Upload API - Icons, Banners & Components
 * Handles custom uploads with quota management
 * All uploads stored in centralized 'frames' folder
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const multer = require('multer');
const s3DriveService = require('../../services/s3DriveService');

// Multer configuration for memory storage
const storage = multer.memoryStorage();

// Image upload middleware
const uploadImage = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024, // 5MB limit for icons/banners
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files are allowed'), false);
        }
    }
});

// Media upload middleware (images, video, audio, documents)
const uploadMedia = multer({
    storage,
    limits: {
        fileSize: 50 * 1024 * 1024, // 50MB limit for media
    },
    fileFilter: (req, file, cb) => {
        const allowedMimes = [
            // Images
            'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
            // Video
            'video/mp4', 'video/webm', 'video/quicktime',
            // Audio
            'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm',
            // Documents
            'application/pdf', 'text/plain'
        ];
        if (allowedMimes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error(`File type not allowed: ${file.mimetype}`), false);
        }
    }
});

/**
 * Upload custom icon for frame
 * POST /api/frames/:frameId/icon/upload
 */
router.post('/:frameId/icon/upload', uploadImage.single('icon'), async (req, res) => {
    try {
        const { frameId } = req.params;
        const workspaceId = req.headers['x-workspace-id'] || req.query.workspaceId;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'No file provided' });
        }

        if (!workspaceId) {
            return res.status(400).json({ error: 'Workspace ID required' });
        }

        // Check quota before upload
        const stats = await s3DriveService.getStorageStats(workspaceId);
        const fileSizeMB = file.size / (1024 * 1024);
        
        if (stats.usedGB + fileSizeMB / 1024 > stats.quotaGB) {
            return res.status(413).json({ 
                error: 'Storage quota exceeded', 
                details: {
                    used: stats.usedGB,
                    quota: stats.quotaGB,
                    required: fileSizeMB / 1024
                }
            });
        }

        // Upload to centralized frames folder with 'icon' asset type
        const uploadedFile = await s3DriveService.uploadFrameAsset(
            workspaceId,
            frameId,
            file,
            'icon'  // assetType parameter
        );

        // Get download URL
        const { url } = await s3DriveService.getDownloadUrl(workspaceId, uploadedFile.id);

        res.json({
            success: true,
            url: url,
            fileId: uploadedFile.id,
            quotaUsed: stats.usedGB,
            quotaTotal: stats.quotaGB
        });

    } catch (error) {
        console.error('[Frame Icon Upload] Error:', error);
        res.status(500).json({ error: error.message || 'Upload failed' });
    }
});

/**
 * Upload custom banner for frame
 * POST /api/frames/:frameId/banner/upload
 */
router.post('/:frameId/banner/upload', uploadImage.single('banner'), async (req, res) => {
    try {
        const { frameId } = req.params;
        const workspaceId = req.headers['x-workspace-id'] || req.query.workspaceId;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'No file provided' });
        }

        if (!workspaceId) {
            return res.status(400).json({ error: 'Workspace ID required' });
        }

        // Check quota before upload
        const stats = await s3DriveService.getStorageStats(workspaceId);
        const fileSizeMB = file.size / (1024 * 1024);
        
        if (stats.usedGB + fileSizeMB / 1024 > stats.quotaGB) {
            return res.status(413).json({ 
                error: 'Storage quota exceeded', 
                details: {
                    used: stats.usedGB,
                    quota: stats.quotaGB,
                    required: fileSizeMB / 1024
                }
            });
        }

        // Upload to centralized frames folder with 'banner' asset type
        const uploadedFile = await s3DriveService.uploadFrameAsset(
            workspaceId,
            frameId,
            file,
            'banner'  // assetType parameter
        );

        // Get download URL
        const { url } = await s3DriveService.getDownloadUrl(workspaceId, uploadedFile.id);

        res.json({
            success: true,
            url: url,
            fileId: uploadedFile.id,
            quotaUsed: stats.usedGB,
            quotaTotal: stats.quotaGB
        });

    } catch (error) {
        console.error('[Frame Banner Upload] Error:', error);
        res.status(500).json({ error: error.message || 'Upload failed' });
    }
});

/**
 * Upload component media (used in slash command components)
 * Supports images, videos, audio, documents
 * POST /api/frames/:frameId/component/upload
 */
router.post('/:frameId/component/upload', uploadMedia.single('media'), async (req, res) => {
    try {
        const { frameId } = req.params;
        const { componentType } = req.query; // e.g., 'image', 'video', 'audio'
        const workspaceId = req.headers['x-workspace-id'] || req.query.workspaceId;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'No file provided' });
        }

        if (!workspaceId) {
            return res.status(400).json({ error: 'Workspace ID required' });
        }

        // Check quota before upload
        const stats = await s3DriveService.getStorageStats(workspaceId);
        const fileSizeMB = file.size / (1024 * 1024);
        
        if (stats.usedGB + fileSizeMB / 1024 > stats.quotaGB) {
            return res.status(413).json({ 
                error: 'Storage quota exceeded', 
                details: {
                    used: stats.usedGB,
                    quota: stats.quotaGB,
                    required: fileSizeMB / 1024,
                    message: 'Unable to upload: storage quota reached'
                }
            });
        }

        // Upload to centralized frames folder with 'component' asset type
        const uploadedFile = await s3DriveService.uploadFrameAsset(
            workspaceId,
            frameId,
            file,
            `component_${componentType || 'media'}`  // assetType includes component type
        );

        // Get download URL
        const { url } = await s3DriveService.getDownloadUrl(workspaceId, uploadedFile.id);

        res.json({
            success: true,
            url: url,
            fileId: uploadedFile.id,
            assetType: `component_${componentType}`,
            filename: uploadedFile.name,
            quotaUsed: stats.usedGB,
            quotaTotal: stats.quotaGB,
            quotaPercentage: (stats.usedGB / stats.quotaGB) * 100
        });

    } catch (error) {
        console.error('[Frame Component Upload] Error:', error);
        res.status(500).json({ error: error.message || 'Upload failed' });
    }
});

/**
 * Get current quota status
 * GET /api/frames/quota
 */
router.get('/quota', async (req, res) => {
    try {
        const workspaceId = req.params.workspaceId || req.headers['x-workspace-id'] || req.query.workspaceId;

        if (!workspaceId) {
            return res.status(400).json({ error: 'Workspace ID required' });
        }

        const stats = await s3DriveService.getStorageStats(workspaceId);

        res.json({
            success: true,
            used: stats.usedGB,
            quota: stats.quotaGB,
            percentage: (stats.usedGB / stats.quotaGB) * 100,
            remaining: stats.quotaGB - stats.usedGB,
            canUpload: stats.usedGB < stats.quotaGB
        });

    } catch (error) {
        console.error('[Frame Quota] Error:', error);
        res.status(500).json({ error: error.message || 'Failed to get quota' });
    }
});

module.exports = router;
