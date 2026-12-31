const dataStoreService = require('../services/dataStoreService');

// ==========================================
// SCHEMAS (Tables)
// ==========================================

// Get all tables for user
exports.getTables = async (req, res) => {
    try {
        const userId = req.user.id;
        const limit = parseInt(req.query.limit) || 50;
        const lastKey = req.query.lastKey ? JSON.parse(req.query.lastKey) : null;

        const result = await dataStoreService.listTables(userId, { limit, lastKey });

        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('[DataStore] Get tables error:', error);
        res.status(500).json({ error: 'Failed to fetch tables' });
    }
};

exports.createTable = async (req, res) => {
    try {
        const { name, fields } = req.body;
        if (!name) return res.status(400).json({ error: 'Table name is required' });

        const table = await dataStoreService.createTable(req.user.id, name, fields);
        res.status(201).json(table);
    } catch (error) {
        res.status(500).json({ error: 'Failed to create table' });
    }
};

exports.getTable = async (req, res) => {
    try {
        const table = await dataStoreService.getTable(req.user.id, req.params.tableId);
        if (!table) return res.status(404).json({ error: 'Table not found' });
        res.json(table);
    } catch (error) {
        res.status(500).json({ error: 'Failed to get table' });
    }
};

exports.updateTable = async (req, res) => {
    try {
        const table = await dataStoreService.updateTable(req.user.id, req.params.tableId, req.body);
        res.json(table);
    } catch (error) {
        res.status(500).json({ error: 'Failed to update table' });
    }
};

exports.deleteTable = async (req, res) => {
    try {
        await dataStoreService.deleteTable(req.user.id, req.params.tableId);
        res.json({ success: true, message: 'Table deleted' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete table' });
    }
};

// ==========================================
// DATA (Items)
// ==========================================

// Get items in a table
exports.getItems = async (req, res) => {
    try {
        const { tableId } = req.params;
        const limit = parseInt(req.query.limit) || 100;
        const lastKey = req.query.lastKey ? JSON.parse(req.query.lastKey) : null;

        const result = await dataStoreService.listItems(tableId, { limit, lastKey });

        res.json({
            success: true,
            ...result
        });
    } catch (error) {
        console.error('[DataStore] Get items error:', error);
        res.status(500).json({ error: 'Failed to fetch items' });
    }
};

exports.createItem = async (req, res) => {
    try {
        const item = await dataStoreService.createItem(
            req.params.tableId,
            req.body.data,
            req.user.id
        );
        res.status(201).json(item);
    } catch (error) {
        if (error.validationErrors) {
            return res.status(400).json({
                error: 'Validation failed',
                details: error.validationErrors
            });
        }
        res.status(500).json({ error: 'Failed to create item' });
    }
};

exports.getItem = async (req, res) => {
    try {
        const item = await dataStoreService.getItem(req.params.tableId, req.params.itemId);
        if (!item) return res.status(404).json({ error: 'Item not found' });
        res.json(item);
    } catch (error) {
        res.status(500).json({ error: 'Failed to get item' });
    }
};

exports.updateItem = async (req, res) => {
    try {
        const item = await dataStoreService.updateItem(
            req.params.tableId,
            req.params.itemId,
            req.body.data,
            req.user.id
        );
        res.json(item);
    } catch (error) {
        if (error.validationErrors) {
            return res.status(400).json({
                error: 'Validation failed',
                details: error.validationErrors
            });
        }
        res.status(500).json({ error: 'Failed to update item' });
    }
};

exports.deleteItem = async (req, res) => {
    try {
        await dataStoreService.deleteItem(req.params.tableId, req.params.itemId);
        res.json({ success: true, message: 'Item deleted' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete item' });
    }
};
