/**
 * Frames API Routes
 * CRUD endpoints for Frame Builder content
 * All routes are workspace-scoped for multi-tenancy isolation
 */

const express = require('express');
const router = express.Router();
const framesService = require('../services/framesService');
const authMiddleware = require('../middleware/authMiddleware');
const workspaceService = require('../services/workspaceService');
const userService = require('../services/userService');
// cacheMiddleware removed — doesn't exist

// Apply auth middleware to all routes
router.use(authMiddleware);

/**
 * Helper: Validate user has access to the workspace
 * Handles both integer and UUID workspace IDs.
 * RDS workspace owner_id is an integer; userId is a Cognito sub (UUID string).
 * We resolve both via member check OR Cognito sub comparison.
 */
async function validateWorkspaceAccess(userId, workspaceId) {
    if (!workspaceId) {
        const err = new Error('Workspace ID required');
        err.status = 400;
        throw err;
    }

    const workspace = await workspaceService.getWorkspaceById(workspaceId);
    if (!workspace) {
        const err = new Error('Workspace not found');
        err.status = 404;
        throw err;
    }

    // Check 1: Direct owner match (owner_id = Cognito sub or integer id)
    if (workspace.owner_id && String(workspace.owner_id) === String(userId)) {
        return workspace;
    }

    // Check 2: Resolve Cognito sub to RDS integer and compare (for RDS workspaces)
    try {
        const rdsUser = await userService.getUserFromRDS(userId);
        if (rdsUser && rdsUser.id && String(workspace.owner_id) === String(rdsUser.id)) {
            return workspace;
        }
    } catch (_) { /* ignore resolution errors */ }

    // Check 3: Member check (workspace_members table)
    const member = await workspaceService.getWorkspaceMember(workspaceId, userId);
    if (member && member.status === 'active') {
        return workspace;
    }

    const err = new Error('Access denied to this workspace');
    err.status = 403;
    throw err;
}

/**
 * List all frames for current workspace
 * GET /api/frames?workspaceId=xxx
 */
router.get('/', async (req, res) => {
    try {
        const workspaceId = req.query.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frames = await framesService.listFrames(workspaceId);
        res.json({ frames });
    } catch (error) {
        console.error('[Frames API] List error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to list frames' });
    }
});

/**
 * Get a single frame
 * GET /api/frames/:id?workspaceId=xxx
 */
router.get('/:id', async (req, res) => {
    try {
        const workspaceId = req.query.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.getFrame(workspaceId, req.params.id);
        if (!frame) {
            return res.status(404).json({ error: 'Frame not found' });
        }
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Get error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to get frame' });
    }
});

/**
 * Create a new frame
 * POST /api/frames
 */
router.post('/', async (req, res) => {
    try {
        const workspaceId = req.body.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.createFrame(workspaceId, req.body);
        res.status(201).json({ frame });
    } catch (error) {
        console.error('[Frames API] Create error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to create frame' });
    }
});

/**
 * Update a frame
 * PUT /api/frames/:id
 */
router.put('/:id', async (req, res) => {
    try {
        const workspaceId = req.body.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.updateFrame(workspaceId, req.params.id, req.body);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Update error:', error);
        if (error.message === 'Frame not found') {
            return res.status(404).json({ error: 'Frame not found' });
        }
        res.status(error.status || 500).json({ error: error.message || 'Failed to update frame' });
    }
});

/**
 * Delete a frame
 * DELETE /api/frames/:id?workspaceId=xxx
 */
router.delete('/:id', async (req, res) => {
    try {
        const workspaceId = req.query.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        await framesService.deleteFrame(workspaceId, req.params.id);
        res.json({ success: true });
    } catch (error) {
        console.error('[Frames API] Delete error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to delete frame' });
    }
});

/**
 * Duplicate a frame
 * POST /api/frames/:id/duplicate
 */
router.post('/:id/duplicate', async (req, res) => {
    try {
        const workspaceId = req.body.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.duplicateFrame(workspaceId, req.params.id);
        res.status(201).json({ frame });
    } catch (error) {
        console.error('[Frames API] Duplicate error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to duplicate frame' });
    }
});

/**
 * Move frame to trash
 * POST /api/frames/:id/trash
 */
router.post('/:id/trash', async (req, res) => {
    try {
        const workspaceId = req.body.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.moveToTrash(workspaceId, req.params.id);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Trash error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to move to trash' });
    }
});

/**
 * Restore frame from trash
 * POST /api/frames/:id/restore
 */
router.post('/:id/restore', async (req, res) => {
    try {
        const workspaceId = req.body.workspaceId || req.headers['x-workspace-id'];
        const userId = req.user?.sub;

        await validateWorkspaceAccess(userId, workspaceId);

        const frame = await framesService.restoreFromTrash(workspaceId, req.params.id);
        res.json({ frame });
    } catch (error) {
        console.error('[Frames API] Restore error:', error);
        res.status(error.status || 500).json({ error: error.message || 'Failed to restore from trash' });
    }
});

module.exports = router;
