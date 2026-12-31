/**
 * Public Frames Routes
 * No authentication required - serves published frames only
 */

const express = require('express');
const router = express.Router();
const framesService = require('../services/framesService');

/**
 * Get all published frames in a workspace
 * GET /api/public/:workspaceId/frames
 */
router.get('/:workspaceId/frames', async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const allFrames = await framesService.listFrames(workspaceId);
        
        // Filter to only published frames
        const publishedFrames = allFrames.filter(frame => frame.isPublished);
        
        res.json({ frames: publishedFrames });
    } catch (error) {
        console.error('[Public Frames API] List error:', error);
        res.status(500).json({ error: 'Failed to load frames' });
    }
});

/**
 * Get a single published frame
 * GET /api/public/:workspaceId/frames/:id
 */
router.get('/:workspaceId/frames/:id', async (req, res) => {
    try {
        const { workspaceId, id } = req.params;
        const frame = await framesService.getFrame(workspaceId, id);
        
        if (!frame) {
            return res.status(404).json({ error: 'Frame not found' });
        }

        if (!frame.isPublished) {
            return res.status(404).json({ error: 'Frame not published' });
        }

        res.json({ frame });
    } catch (error) {
        console.error('[Public Frames API] Get error:', error);
        res.status(500).json({ error: 'Failed to load frame' });
    }
});

module.exports = router;
