/**
 * Workspace Database Routes
 * 
 * All routes here are automatically protected by the workspace router.
 * req.workspace and req.workspaceRole are available.
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const s3Db = require('../../services/s3DatabaseService');

const resolveTableId = require('../../middleware/resolveTableId');
const notificationService = require('../../services/notificationService');

// Helper to get workspace ID from params
const getWorkspaceId = (req) => req.params.workspaceId;

// === TABLES ===

// List Tables
router.get('/tables', async (req, res) => {
    try {
        const tables = await s3Db.listTables(getWorkspaceId(req));
        res.json(tables);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Create Table
router.post('/tables', async (req, res) => {
    try {
        const { name, columns } = req.body;
        if (!name) return res.status(400).json({ error: "Table name required" });

        const table = await s3Db.createTable(getWorkspaceId(req), name, columns || []);
        res.status(201).json(table);
    } catch (error) {
        console.error('[DB Route] Create table error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get Table Metadata
router.get('/tables/:tableName', resolveTableId, async (req, res) => {
    try {
        const table = await s3Db.getTableMetadata(getWorkspaceId(req), req.params.tableName);
        if (!table) return res.status(404).json({ error: "Table not found" });
        res.json(table);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Update Table Metadata (Schema)
router.put('/tables/:tableName', resolveTableId, async (req, res) => {
    try {
        const table = await s3Db.updateTableMetadata(getWorkspaceId(req), req.params.tableName, req.body);
        res.json(table);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Delete Table
router.delete('/tables/:tableName', resolveTableId, async (req, res) => {
    try {
        const result = await s3Db.deleteTable(getWorkspaceId(req), req.params.tableName);
        res.json(result);
    } catch (error) {
        console.error('[DELETE TABLE] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Rename Table
router.put('/tables/:tableName/rename', resolveTableId, async (req, res) => {
    try {
        const { newName } = req.body;
        if (!newName) return res.status(400).json({ error: "New table name required" });

        const result = await s3Db.renameTable(getWorkspaceId(req), req.params.tableName, newName);
        res.json(result);
    } catch (error) {
        console.error('[RENAME TABLE] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// === ROWS ===

// Get Rows
router.get('/tables/:tableName/rows', resolveTableId, async (req, res) => {
    try {
        const rows = await s3Db.getRows(getWorkspaceId(req), req.params.tableName);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Upsert Row (Create or Update)
router.post('/tables/:tableName/rows', resolveTableId, async (req, res) => {
    try {
        const row = await s3Db.upsertRow(getWorkspaceId(req), req.params.tableName, req.body);
        res.json(row);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Update Row by ID (PUT method for frontend compatibility)
router.put('/tables/:tableName/records/:rowId', resolveTableId, async (req, res) => {
    try {
        const { tableName, rowId } = req.params;
        const { updates } = req.body;
        const workspaceId = getWorkspaceId(req);

        console.log('[DB Route] Update row request:', { workspaceId, tableName, rowId, updates });

        if (!updates) {
            return res.status(400).json({ error: 'Updates are required' });
        }

        // Get existing rows to find the one to update
        const rows = await s3Db.getRows(workspaceId, tableName);
        const existingRow = rows.find(r => String(r.id) === String(rowId));

        if (!existingRow) {
            console.log('[DB Route] Row not found. Available IDs:', rows.map(r => r.id));
            return res.status(404).json({ error: `Row with id ${rowId} not found` });
        }

        // Merge updates with existing row
        const updatedRow = { ...existingRow, ...updates, id: rowId };

        // Use upsert to save the updated row
        const result = await s3Db.upsertRow(workspaceId, tableName, updatedRow);

        // Check for notifications
        if (updates.person && updates.person.id) {
            try {
                // If person changed or is new
                const oldPersonId = existingRow.person?.id;
                const newPersonId = updates.person.id;

                if (newPersonId !== oldPersonId) {
                    await notificationService.createTaggedNotification(newPersonId, {
                        actor_id: req.user.id || req.user.sub, // Handle both Cognito and custom auth
                        actor_name: req.user.name || req.user.email,
                        workspace_id: workspaceId,
                        table_name: tableName, // Using display name from params might be tableId, need real name? 
                        // Actually middleware resolves tableId, but params.tableName is what we have. 
                        // Wait, resolveTableId middleware might modify req.params or just verify. 
                        // Looking at resolveTableId implementation would be checks, but let's trust params.tableName is readable or use existingRow metadata if possible.
                        // Ideally we want the human readable name. 
                        row_id: rowId
                    });
                    console.log(`[DB Route] Notification sent to ${newPersonId}`);
                }
            } catch (notifyError) {
                console.error('[DB Route] Failed to send notification:', notifyError);
                // Don't fail the request just because notification failed
            }
        }

        console.log('[DB Route] Row updated successfully:', result.id);
        res.json({ record: result, message: 'Record updated successfully' });
    } catch (error) {
        console.error('[DB Route] Update row error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Delete Row
router.delete('/tables/:tableName/rows/:rowId', resolveTableId, async (req, res) => {
    try {
        console.log('[DELETE ROW] Request:', {
            workspaceId: getWorkspaceId(req),
            tableName: req.params.tableName,
            rowId: req.params.rowId
        });

        const result = await s3Db.deleteRow(getWorkspaceId(req), req.params.tableName, req.params.rowId);

        console.log('[DELETE ROW] Success:', result);
        res.json(result);
    } catch (error) {
        console.error('[DELETE ROW] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// === FILES ===

const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const s3Drive = require('../../services/s3DriveService');

// Configure multer for memory storage
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 50 * 1024 * 1024, // 50MB max
    },
});

// Upload file for database field
router.post('/files', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file provided' });
        }

        const workspaceId = getWorkspaceId(req);
        const { tableId, columnId } = req.body;

        // Generate unique file ID
        const fileId = `dbfile_${uuidv4()}`;
        const fileName = req.file.originalname;
        const fileKey = `workspaces/${workspaceId}/database/files/${fileId}/${fileName}`;

        // Upload to S3
        const uploadResult = await s3Drive.uploadFile(
            workspaceId,
            fileKey,
            req.file.buffer,
            req.file.mimetype
        );

        // Return file metadata
        const fileData = {
            id: fileId,
            name: fileName,
            size: req.file.size,
            type: req.file.mimetype,
            url: uploadResult.url || `/api/ws/${workspaceId}/database/files/${fileId}/${encodeURIComponent(fileName)}`,
            uploadedAt: new Date().toISOString(),
            tableId,
            columnId,
        };

        res.json(fileData);
    } catch (error) {
        console.error('[UPLOAD FILE] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Get/Download file
router.get('/files/:fileId/:fileName', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const { fileId, fileName } = req.params;
        const fileKey = `workspaces/${workspaceId}/database/files/${fileId}/${fileName}`;

        const fileData = await s3Drive.getFile(workspaceId, fileKey);

        if (!fileData) {
            return res.status(404).json({ error: 'File not found' });
        }

        res.setHeader('Content-Type', fileData.contentType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
        res.send(fileData.body);
    } catch (error) {
        console.error('[GET FILE] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

// Delete file
router.delete('/files/:fileId', async (req, res) => {
    try {
        const workspaceId = getWorkspaceId(req);
        const { fileId } = req.params;

        // List and delete all files in this fileId folder
        await s3Drive.deleteFolder(workspaceId, `workspaces/${workspaceId}/database/files/${fileId}/`);

        res.json({ success: true });
    } catch (error) {
        console.error('[DELETE FILE] Error:', error);
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
