/**
 * Workspace Frames Routes
 * 
 * All routes here are automatically protected by the workspace router.
 * req.workspace and req.workspaceRole are available.
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const framesService = require('../../services/framesService');
const { migrateFrames, cleanupInvalidFrames } = require('../../scripts/migrate-frames');

// Helper to get workspace ID from params
const getWorkspaceId = (req) => req.params.workspaceId;

// List all frames
router.get('/', async (req, res) => {
    try {
        const frames = await framesService.listFrames(getWorkspaceId(req));
        res.json({ frames });
    } catch (error) {
        console.error('[Frames API] List error:', error);
        res.status(500).json({ error: 'Failed to list frames' });
    }
});

// Get a single frame
router.get('/:id', async (req, res) => {
    try {
        const frame = await framesService.getFrame(getWorkspaceId(req), req.params.id);
        if (!frame) {
            return res.status(404).json({ error: 'Frame not found' });
        }
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Get error:', error);
        res.status(500).json({ error: 'Failed to get frame' });
    }
});

// Create a new frame
router.post('/', async (req, res) => {
    try {
        const frame = await framesService.createFrame(getWorkspaceId(req), req.body);
        res.status(201).json({ frame });
    } catch (error) {
        console.error('[Frames API] Create error:', error);
        res.status(500).json({ error: 'Failed to create frame' });
    }
});

// Update a frame
router.put('/:id', async (req, res) => {
    try {
        const frame = await framesService.updateFrame(getWorkspaceId(req), req.params.id, req.body);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Update error:', error);
        if (error.message === 'Frame not found') {
            return res.status(404).json({ error: 'Frame not found' });
        }
        res.status(500).json({ error: 'Failed to update frame' });
    }
});

// Delete a frame
router.delete('/:id', async (req, res) => {
    try {
        await framesService.deleteFrame(getWorkspaceId(req), req.params.id);
        res.json({ success: true });
    } catch (error) {
        console.error('[Frames API] Delete error:', error);
        res.status(500).json({ error: 'Failed to delete frame' });
    }
});

// Duplicate a frame
router.post('/:id/duplicate', async (req, res) => {
    try {
        const frame = await framesService.duplicateFrame(getWorkspaceId(req), req.params.id);
        res.status(201).json({ frame });
    } catch (error) {
        console.error('[Frames API] Duplicate error:', error);
        res.status(500).json({ error: 'Failed to duplicate frame' });
    }
});

// Move frame to trash
router.post('/:id/trash', async (req, res) => {
    try {
        const frame = await framesService.moveToTrash(getWorkspaceId(req), req.params.id);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Trash error:', error);
        res.status(500).json({ error: 'Failed to move to trash' });
    }
});

// Restore frame from trash
router.post('/:id/restore', async (req, res) => {
    try {
        const frame = await framesService.restoreFromTrash(getWorkspaceId(req), req.params.id);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Restore error:', error);
        res.status(500).json({ error: 'Failed to restore from trash' });
    }
});

// ============================================
// PUBLISHING ENDPOINTS
// ============================================

/**
 * Get publish status
 * GET /api/ws/:workspaceId/frames/:id/publish
 */
router.get('/:id/publish', async (req, res) => {
    try {
        const frame = await framesService.getFrame(getWorkspaceId(req), req.params.id);
        if (!frame) {
            return res.status(404).json({ error: 'Frame not found' });
        }
        
        const publicUrl = frame.isPublished 
            ? `${process.env.PUBLIC_BASE_URL || 'http://localhost:8080'}/public/${getWorkspaceId(req)}/${req.params.id}`
            : null;

        res.json({
            isPublished: frame.isPublished || false,
            publicUrl,
            customDomain: frame.customDomain || null,
            publishedAt: frame.publishedAt || null
        });
    } catch (error) {
        console.error('[Frames API] Get publish status error:', error);
        res.status(500).json({ error: 'Failed to get publish status' });
    }
});

/**
 * Publish frame (and all subpages)
 * POST /api/ws/:workspaceId/frames/:id/publish
 */
router.post('/:id/publish', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const frameId = req.params.id;
        
        // Get the frame
        const frame = await framesService.getFrame(workspaceId, frameId);
        if (!frame) {
            return res.status(404).json({ error: 'Frame not found' });
        }

        // Update this frame to published
        await framesService.updateFrame(workspaceId, frameId, {
            isPublished: true,
            publishedAt: new Date().toISOString()
        });

        // Get all subpages recursively and publish them too
        const allFrames = await framesService.listFrames(workspaceId);
        const subpageIds = getSubpageIds(allFrames, frameId);
        
        for (const subId of subpageIds) {
            await framesService.updateFrame(workspaceId, subId, {
                isPublished: true,
                publishedAt: new Date().toISOString()
            });
        }

        const publicUrl = `${process.env.PUBLIC_BASE_URL || 'http://localhost:8080'}/public/${workspaceId}/${frameId}`;

        res.json({
            success: true,
            isPublished: true,
            publicUrl,
            subpagesPublished: subpageIds.length
        });
    } catch (error) {
        console.error('[Frames API] Publish error:', error);
        res.status(500).json({ error: 'Failed to publish frame' });
    }
});

/**
 * Unpublish frame (and all subpages)
 * DELETE /api/ws/:workspaceId/frames/:id/publish
 */
router.delete('/:id/publish', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const frameId = req.params.id;
        
        // Update this frame to unpublished
        await framesService.updateFrame(workspaceId, frameId, {
            isPublished: false,
            publishedAt: null
        });

        // Get all subpages and unpublish them too
        const allFrames = await framesService.listFrames(workspaceId);
        const subpageIds = getSubpageIds(allFrames, frameId);
        
        for (const subId of subpageIds) {
            await framesService.updateFrame(workspaceId, subId, {
                isPublished: false,
                publishedAt: null
            });
        }

        res.json({
            success: true,
            isPublished: false,
            subpagesUnpublished: subpageIds.length
        });
    } catch (error) {
        console.error('[Frames API] Unpublish error:', error);
        res.status(500).json({ error: 'Failed to unpublish frame' });
    }
});

// Helper function to get all subpage IDs recursively
function getSubpageIds(allFrames, parentId) {
    const ids = [];
    const children = allFrames.filter(f => f.parentId === parentId);
    
    for (const child of children) {
        ids.push(child.id);
        ids.push(...getSubpageIds(allFrames, child.id));
    }
    
    return ids;
}

// ============================================
// ADMIN / MAINTENANCE ENDPOINTS
// ============================================

/**
 * Migrate frames to new schema (fix missing fields)
 * POST /api/ws/:workspaceId/frames/migrate
 */
router.post('/migrate', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        console.log(`[Frames API] Starting migration for workspace: ${workspaceId}`);
        
        const result = await migrateFrames(workspaceId);
        
        res.json({ 
            success: true, 
            message: 'Frame migration completed',
            ...result 
        });
    } catch (error) {
        console.error('[Frames API] Migration error:', error);
        res.status(500).json({ error: 'Migration failed', details: error.message });
    }
});

/**
 * Cleanup corrupted frames (diagnostic only)
 * POST /api/ws/:workspaceId/frames/cleanup
 */
router.post('/cleanup', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        console.log(`[Frames API] Starting cleanup check for workspace: ${workspaceId}`);
        
        const result = await cleanupInvalidFrames(workspaceId);
        
        res.json({ 
            success: true, 
            message: 'Cleanup check completed (no frames deleted)',
            ...result 
        });
    } catch (error) {
        console.error('[Frames API] Cleanup error:', error);
        res.status(500).json({ error: 'Cleanup failed', details: error.message });
    }
});

/**
 * Force refresh all frames (clears cache, reloads from S3)
 * POST /api/ws/:workspaceId/frames/refresh
 */
router.post('/refresh', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const frames = await framesService.listFrames(workspaceId);
        
        res.json({ 
            success: true, 
            message: 'Frames refreshed from database',
            count: frames.length,
            frames 
        });
    } catch (error) {
        console.error('[Frames API] Refresh error:', error);
        res.status(500).json({ error: 'Refresh failed' });
    }
});

/**
 * FRESH START - Delete all frames in workspace
 * DELETE /api/ws/:workspaceId/frames/all
 * WARNING: This cannot be undone!
 */
router.delete('/all', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const { confirm } = req.body;
        
        if (confirm !== 'DELETE_ALL_FRAMES') {
            return res.status(400).json({ 
                error: 'Confirmation required',
                message: 'Send { "confirm": "DELETE_ALL_FRAMES" } to proceed'
            });
        }
        
        const frames = await framesService.listFrames(workspaceId);
        let deleted = 0;
        
        for (const frame of frames) {
            await framesService.deleteFrame(workspaceId, frame.id);
            deleted++;
        }
        
        console.log(`[Frames API] Deleted all ${deleted} frames in workspace ${workspaceId}`);
        
        res.json({ 
            success: true, 
            message: `All frames deleted successfully`,
            deleted 
        });
    } catch (error) {
        console.error('[Frames API] Delete all error:', error);
        res.status(500).json({ error: 'Failed to delete all frames' });
    }
});

module.exports = router;
