/**
 * Workspace Drive Routes
 * 
 * All routes here are automatically protected by the workspace router.
 * req.workspace and req.workspaceRole are available.
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const s3DriveService = require('../../services/s3DriveService');
const notificationService = require('../../services/notificationService');

// Helper to get workspace ID from params
const getWorkspaceId = (req) => req.params.workspaceId;

// Get files and folders
router.get('/files', async (req, res) => {
    try {
        const { folderId } = req.query;
        const items = await s3DriveService.listFiles(getWorkspaceId(req), folderId || null);
        res.json({ success: true, items });
    } catch (error) {
        console.error('Error listing files:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get single item by ID
router.get('/item/:itemId', async (req, res) => {
    try {
        const item = await s3DriveService.getItem(getWorkspaceId(req), req.params.itemId);
        if (!item) {
            return res.status(404).json({ success: false, error: 'Item not found' });
        }
        res.json({ success: true, item });
    } catch (error) {
        console.error('Error getting item:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Create a new folder
router.post('/folder', async (req, res) => {
    try {
        const { name, parentId } = req.body;
        const folder = await s3DriveService.createFolder(getWorkspaceId(req), name, parentId || null);
        res.json({ success: true, folder });
    } catch (error) {
        console.error('Error creating folder:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Upload files
router.post('/upload', upload.array('files'), async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const { parentId } = req.body;
        const files = req.files;
        const userId = req.user?.id || req.user?.sub;

        if (!files || files.length === 0) {
            return res.status(400).json({ success: false, error: 'No files provided' });
        }

        const uploadedFiles = await s3DriveService.uploadFiles(
            workspaceId,
            files,
            parentId || null
        );

        // Send notifications for auto-renamed files
        if (userId) {
            for (const file of uploadedFiles) {
                if (file.wasRenamed) {
                    try {
                        await notificationService.createFileRenameNotification(userId, {
                            originalName: file.originalName,
                            newName: file.name,
                            fileId: file.id,
                            folderName: parentId ? 'folder' : 'root',
                            workspaceId: workspaceId
                        });
                    } catch (notifError) {
                        console.warn('[Drive] Failed to create rename notification:', notifError.message);
                    }
                }
            }
        }

        res.json({ success: true, files: uploadedFiles });
    } catch (error) {
        if (error.code === 'QUOTA_EXCEEDED') {
            return res.status(413).json({
                success: false,
                error: 'Storage quota exceeded',
                details: error.details
            });
        }
        console.error('Error uploading files:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Delete file or folder
router.delete('/item/:itemId', async (req, res) => {
    try {
        await s3DriveService.deleteItem(getWorkspaceId(req), req.params.itemId);
        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting item:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Rename file or folder
router.patch('/item/:itemId/rename', async (req, res) => {
    try {
        const { name } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, error: 'Name is required' });
        }
        const item = await s3DriveService.renameItem(getWorkspaceId(req), req.params.itemId, name.trim());
        res.json({ success: true, item });
    } catch (error) {
        console.error('Error renaming item:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get download URL (presigned)
router.get('/item/:itemId/download', async (req, res) => {
    try {
        const result = await s3DriveService.getDownloadUrl(getWorkspaceId(req), req.params.itemId);
        res.json({ success: true, ...result });
    } catch (error) {
        console.error('Error getting download URL:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Generate share link
router.post('/item/:itemId/share', async (req, res) => {
    try {
        const shareInfo = await s3DriveService.generateShareLink(getWorkspaceId(req), req.params.itemId);
        res.json({ success: true, ...shareInfo });
    } catch (error) {
        console.error('Error generating share link:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Update share settings
router.patch('/item/:itemId/share', async (req, res) => {
    try {
        const { isPublic, allowDownload } = req.body;
        const shareInfo = await s3DriveService.updateShareSettings(getWorkspaceId(req), req.params.itemId, {
            isPublic: isPublic !== undefined ? isPublic : undefined,
            allowDownload: allowDownload !== undefined ? allowDownload : undefined
        });
        res.json({ success: true, ...shareInfo });
    } catch (error) {
        console.error('Error updating share settings:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Get storage usage stats
router.get('/storage', async (req, res) => {
    try {
        const stats = await s3DriveService.getStorageStats(getWorkspaceId(req));
        res.json({ success: true, ...stats });
    } catch (error) {
        console.error('Error getting storage stats:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Upload frame asset
router.post('/frames/upload', upload.single('file'), async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const { frameName, frameId } = req.body;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ success: false, error: 'No file provided' });
        }

        const frameIdentifier = frameId || frameName || 'Untitled Frame';
        const uploadedFile = await s3DriveService.uploadFrameAsset(
            workspaceId,
            frameIdentifier,
            file,
            'component_media'
        );

        const { url } = await s3DriveService.getDownloadUrl(workspaceId, uploadedFile.id);

        res.json({
            success: true,
            file: uploadedFile,
            url: url
        });
    } catch (error) {
        console.error('Error uploading frame asset:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;
