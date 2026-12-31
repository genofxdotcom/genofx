/**
 * Frames Service - Backend storage for Frame Builder content
 * Uses S3 for content storage, workspace-scoped
 */

const { PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { v4: uuidv4 } = require('uuid');
const { storageClient, BUCKETS } = require('../config/storage');

const BUCKET_NAME = BUCKETS.storage;
const FRAMES_PREFIX = 'frames/';

/**
 * Generate a unique frame ID
 */
const generateFrameId = () => `frame_${Date.now()}_${uuidv4().split('-')[0]}`;

/**
 * Get S3 key for a frame
 */
const getFrameKey = (workspaceId, frameId) => `${FRAMES_PREFIX}${workspaceId}/${frameId}.json`;

/**
 * Calculate the depth of a frame in the hierarchy
 * Returns 0 for root frames, 1 for first-level children, etc.
 */
const calculateFrameDepth = async (workspaceId, parentId) => {
    if (!parentId) return 0;
    
    let depth = 1;
    let currentParentId = parentId;
    
    // Traverse up the tree (max 10 iterations to prevent infinite loops)
    for (let i = 0; i < 10; i++) {
        const parent = await getFrame(workspaceId, currentParentId);
        if (!parent || !parent.parentId) break;
        depth++;
        currentParentId = parent.parentId;
    }
    
    return depth;
};

/**
 * Create a new frame
 * Enforces maximum nesting depth of 5 levels
 */
const createFrame = async (workspaceId, data = {}) => {
    const MAX_DEPTH = 5;
    
    // Check depth limit if this is a subpage
    if (data.parentId) {
        const depth = await calculateFrameDepth(workspaceId, data.parentId);
        if (depth >= MAX_DEPTH) {
            const error = new Error(`Maximum nesting depth of ${MAX_DEPTH} levels reached`);
            error.status = 400;
            throw error;
        }
    }
    
    const frameId = generateFrameId();
    const now = new Date().toISOString();

    const frame = {
        id: frameId,
        title: data.title || 'Untitled',
        iconName: data.iconName || 'sparkles',
        iconColor: data.iconColor || null,
        customImageUrl: data.customImageUrl || null,
        bannerIndex: data.bannerIndex ?? Math.floor(Math.random() * 12),
        bannerUrl: data.bannerUrl || null,
        bannerPosition: data.bannerPosition ?? 50,
        content: data.content || null,
        parentId: data.parentId || null,
        workspace_id: workspaceId,
        created_at: now,
        updated_at: now,
        isFavorite: false,
        isDeleted: false,
    };

    try {
        await storageClient.send(new PutObjectCommand({
            Bucket: BUCKET_NAME,
            Key: getFrameKey(workspaceId, frameId),
            Body: JSON.stringify(frame),
            ContentType: 'application/json',
        }));
        console.log(`[Frames] Created frame ${frameId} in workspace ${workspaceId}`);
    } catch (error) {
        console.error(`[Frames] S3 Error creating frame ${frameId}:`, error.name, error.message);
        console.error(`[Frames] Bucket: ${BUCKET_NAME}, Key: ${getFrameKey(workspaceId, frameId)}`);
        throw error;
    }
    return frame;
};

/**
 * Get a frame by ID
 */
const getFrame = async (workspaceId, frameId) => {
    try {
        const response = await storageClient.send(new GetObjectCommand({
            Bucket: BUCKET_NAME,
            Key: getFrameKey(workspaceId, frameId),
        }));

        const bodyString = await response.Body.transformToString();
        return JSON.parse(bodyString);
    } catch (error) {
        const statusCode = error?.$metadata?.httpStatusCode;
        const errorName = error?.name;
        const errorCode = error?.Code || error?.code;

        if (
            errorName === 'NoSuchKey' ||
            errorName === 'NotFound' ||
            errorCode === 'NoSuchKey' ||
            errorCode === 'NotFound' ||
            statusCode === 404
        ) {
            return null;
        }
        throw error;
    }
};

/**
 * Update an existing frame
 */
const updateFrame = async (workspaceId, frameId, updates) => {
    const existing = await getFrame(workspaceId, frameId);
    if (!existing) {
        console.error(`[Frames] Frame not found for update: ${frameId} in workspace ${workspaceId}`);
        throw new Error('Frame not found');
    }

    const updated = {
        ...existing,
        ...updates,
        updated_at: new Date().toISOString(),
    };

    try {
        await storageClient.send(new PutObjectCommand({
            Bucket: BUCKET_NAME,
            Key: getFrameKey(workspaceId, frameId),
            Body: JSON.stringify(updated),
            ContentType: 'application/json',
        }));
        console.log(`[Frames] Updated frame ${frameId}`);
    } catch (error) {
        console.error(`[Frames] S3 Error updating frame ${frameId}:`, error.name, error.message);
        console.error(`[Frames] Bucket: ${BUCKET_NAME}, Key: ${getFrameKey(workspaceId, frameId)}`);
        throw error;
    }
    return updated;
};

/**
 * Delete a frame (hard delete)
 */
const deleteFrame = async (workspaceId, frameId) => {
    await storageClient.send(new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: getFrameKey(workspaceId, frameId),
    }));
    console.log(`[Frames] Deleted frame ${frameId}`);
};

/**
 * List all frames for a workspace
 */
const listFrames = async (workspaceId) => {
    const prefix = `${FRAMES_PREFIX}${workspaceId}/`;

    let response;
    try {
        response = await storageClient.send(new ListObjectsV2Command({
            Bucket: BUCKET_NAME,
            Prefix: prefix,
        }));
    } catch (error) {
        console.error(`[Frames] S3 ListObjects error for ${prefix}:`, error.message);
        return []; // Gracefully return empty if S3 is unavailable
    }

    if (!response.Contents || response.Contents.length === 0) {
        return [];
    }

    // Fetch all frame contents in parallel
    const frames = await Promise.all(
        response.Contents.map(async (obj) => {
            try {
                const getResponse = await storageClient.send(new GetObjectCommand({
                    Bucket: BUCKET_NAME,
                    Key: obj.Key,
                }));
                const bodyString = await getResponse.Body.transformToString();
                return JSON.parse(bodyString);
            } catch (error) {
                console.error(`[Frames] Error fetching ${obj.Key}:`, error.message);
                return null;
            }
        })
    );

    // Filter out nulls and deleted frames
    return frames.filter(f => f && !f.isDeleted);
};

/**
 * Duplicate a frame
 */
const duplicateFrame = async (workspaceId, frameId) => {
    const original = await getFrame(workspaceId, frameId);
    if (!original) {
        throw new Error('Original frame not found');
    }

    return createFrame(workspaceId, {
        ...original,
        title: `${original.title} (Copy)`,
    });
};

/**
 * Move frame to trash (soft delete)
 */
const moveToTrash = async (workspaceId, frameId) => {
    return updateFrame(workspaceId, frameId, {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
    });
};

/**
 * Restore frame from trash
 */
const restoreFromTrash = async (workspaceId, frameId) => {
    return updateFrame(workspaceId, frameId, {
        isDeleted: false,
        deletedAt: null,
    });
};

module.exports = {
    createFrame,
    getFrame,
    updateFrame,
    deleteFrame,
    listFrames,
    duplicateFrame,
    moveToTrash,
    restoreFromTrash,
};
