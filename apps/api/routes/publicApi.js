const express = require('express');
const router = express.Router();
const apiKeyAuth = require('../middleware/apiKeyAuth');
const { checkTableAccess } = require('../middleware/checkPermissions');
const dataStoreService = require('../services/dataStoreService');

/**
 * Public API Routes
 * All routes require API key authentication
 * Version: v1
 */

// Apply API key auth to all routes
router.use(apiKeyAuth);

/**
 * Create an item in a table
 * POST /api/v1/public/tables/:tableId/items
 */
router.post('/tables/:tableId/items', checkTableAccess('write'), async (req, res) => {
    try {
        const { tableId } = req.params;
        const { data } = req.body;

        if (!data) {
            return res.status(400).json({ error: 'Missing "data" field in request body' });
        }

        const item = await dataStoreService.createItem(
            tableId,
            data,
            req.apiUser.userId
        );

        res.status(201).json({
            success: true,
            item
        });
    } catch (error) {
        if (error.validationErrors) {
            return res.status(400).json({
                error: 'Validation failed',
                details: error.validationErrors
            });
        }
        res.status(500).json({ error: 'Failed to create item' });
    }
});

/**
 * List items in a table
 * GET /api/v1/public/tables/:tableId/items
 */
router.get('/tables/:tableId/items', checkTableAccess('read'), async (req, res) => {
    try {
        const { tableId } = req.params;
        const items = await dataStoreService.listItems(tableId);

        res.json({
            success: true,
            count: items.length,
            items
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to list items' });
    }
});

/**
 * Get a specific item
 * GET /api/v1/public/tables/:tableId/items/:itemId
 */
router.get('/tables/:tableId/items/:itemId', checkTableAccess('read'), async (req, res) => {
    try {
        const { tableId, itemId } = req.params;
        const item = await dataStoreService.getItem(tableId, itemId);

        if (!item) {
            return res.status(404).json({ error: 'Item not found' });
        }

        res.json({
            success: true,
            item
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to get item' });
    }
});

/**
 * Update an item
 * PUT /api/v1/public/tables/:tableId/items/:itemId
 */
router.put('/tables/:tableId/items/:itemId', checkTableAccess('write'), async (req, res) => {
    try {
        const { tableId, itemId } = req.params;
        const { data } = req.body;

        if (!data) {
            return res.status(400).json({ error: 'Missing "data" field in request body' });
        }

        const item = await dataStoreService.updateItem(
            tableId,
            itemId,
            data,
            req.apiUser.userId
        );

        res.json({
            success: true,
            item
        });
    } catch (error) {
        if (error.validationErrors) {
            return res.status(400).json({
                error: 'Validation failed',
                details: error.validationErrors
            });
        }
        res.status(500).json({ error: 'Failed to update item' });
    }
});

/**
 * Delete an item
 * DELETE /api/v1/public/tables/:tableId/items/:itemId
 */
router.delete('/tables/:tableId/items/:itemId', checkTableAccess('delete'), async (req, res) => {
    try {
        const { tableId, itemId } = req.params;
        await dataStoreService.deleteItem(tableId, itemId);

        res.json({
            success: true,
            message: 'Item deleted'
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete item' });
    }
});

module.exports = router;
