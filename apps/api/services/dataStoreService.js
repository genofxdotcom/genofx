// ── data-store stub (DataStore removed — use RDS via db.query()) ──
const _noopClient = { send: async () => ({}) };
const dynamo = _noopClient;
const dataStore = { put: async () => ({}), get: async () => ({}), update: async () => ({}), delete: async () => ({}), query: async () => ({ Items: [] }), scan: async () => ({ Items: [] }) };
const { TABLE_NAME } = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const { log } = require('../utils/logger');

/**
 * GenofX Data Store Service
 * A No-Code Database Engine on top of DataStore.
 * 
 * Schema Patterns:
 * 1. Table Definitions (Schema)
 *    PK: USER#{userId}
 *    SK: TABLE#{tableId}
 *    
 * 2. Table Data (Rows)
 *    PK: TABLE#{tableId}
 *    SK: ITEM#{itemId}
 */

// ==========================================
// TABLE MANAGEMENT (Schemas)
// ==========================================

/**
 * Create a new Data Table
 * @param {string} userId - Owner of the table
 * @param {string} name - Display name (e.g., "Leads")
 * @param {Array} fields - Array of field definitions
 */
exports.createTable = async (userId, name, fields = []) => {
    const tableId = uuidv4();
    const now = new Date().toISOString();

    const item = {
        PK: `USER#${userId}`,
        SK: `TABLE#${tableId}`,
        EntityType: 'Table',
        id: tableId,
        owner_id: userId,
        name,
        fields, // e.g. [{ id: 'f1', name: 'Email', type: 'email', required: true }]
        created_at: now,
        updated_at: now,
        created_by: userId,
        updated_by: userId
    };

    try {
        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: item
        }));
        return item;
    } catch (error) {
        log.error('DataStore create table error', { userId, name, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * List all tables for a user with pagination
 */
exports.listTables = async (userId, options = {}) => {
    const { limit = 50, lastKey = null } = options;

    try {
        const params = {
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
            FilterExpression: 'EntityType = :entityType',
            ExpressionAttributeValues: {
                ':pk': `USER#${userId}`,
                ':sk': 'TABLE#',
                ':entityType': 'Table'
            },
            Limit: limit
        };

        if (lastKey) {
            params.ExclusiveStartKey = lastKey;
        }

        const result = await dynamo.send(new QueryCommand(params));

        return {
            tables: result.Items || [],
            nextKey: result.LastEvaluatedKey || null,
            count: result.Count
        };
    } catch (error) {
        log.error('DataStore list tables error', { userId, error: error.message, stack: error.stack });
        return [];
    }
};

/**
 * Get a specific table definition
 */
exports.getTable = async (userId, tableId) => {
    try {
        const result = await dynamo.send(new GetCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `TABLE#${tableId}`
            }
        }));
        const table = result.Item;
        if (table) {
            // Inject system fields virtual definition
            const systemFields = [
                { id: 'sys_created_at', name: 'Created At', type: 'created_at', system: true, editable: false },
                { id: 'sys_updated_at', name: 'Last Edited At', type: 'updated_at', system: true, editable: false },
                { id: 'sys_created_by', name: 'Created By', type: 'created_by', system: true, editable: false },
                { id: 'sys_updated_by', name: 'Last Edited By', type: 'updated_by', system: true, editable: false }
            ];
            // Only add if not already present (though they shouldn't be in stored schema usually)
            const existingIds = new Set(table.fields.map(f => f.id));
            if (!existingIds.has('sys_created_at')) {
                table.fields = [...table.fields, ...systemFields];
            }
        }
        return table || null;
    } catch (error) {
        log.error('DataStore get table error', { userId, tableId, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * Update table schema (name or fields)
 */
exports.updateTable = async (userId, tableId, updates) => {
    const { name, fields } = updates;
    const now = new Date().toISOString();

    // Build update expression dynamically
    let updateExp = 'SET updated_at = :now';
    const expValues = { ':now': now };
    const expNames = {};

    if (name) {
        updateExp += ', #name = :name';
        expValues[':name'] = name;
        expNames['#name'] = 'name'; // 'name' is reserved in DataStore
    }

    if (fields) {
        updateExp += ', #fields = :fields';
        expValues[':fields'] = fields;
        expNames['#fields'] = 'fields';
    }

    try {
        const result = await dynamo.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `TABLE#${tableId}`
            },
            UpdateExpression: updateExp,
            ExpressionAttributeValues: expValues,
            ExpressionAttributeNames: expNames,
            ReturnValues: 'ALL_NEW'
        }));
        return result.Attributes;
    } catch (error) {
        log.error('DataStore update table error', { userId, tableId, updates, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * Delete a table AND all its data
 */
exports.deleteTable = async (userId, tableId) => {
    try {
        // 1. Delete the Schema
        await dynamo.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `TABLE#${tableId}`
            }
        }));

        // 2. Delete all Items (handle pagination)
        let hasMore = true;
        let lastKey = null;

        while (hasMore) {
            const result = await exports.listItems(tableId, { limit: 25, lastKey });
            const items = result.items || [];

            // Delete items in batch
            for (const item of items) {
                await dynamo.send(new DeleteCommand({
                    TableName: TABLE_NAME,
                    Key: {
                        PK: `TABLE#${tableId}`,
                        SK: `ITEM#${item.id}`
                    }
                }));
            }

            hasMore = !!result.nextKey;
            lastKey = result.nextKey;
        }

        return { success: true };
    } catch (error) {
        log.error('DataStore delete table error', { userId, tableId, error: error.message, stack: error.stack });
        throw error;
    }
};


// ==========================================
// DATA MANAGEMENT (Items/Rows)
// ==========================================

/**
 * Create a new Item (Row) in a table
 */
exports.createItem = async (tableId, data, userId) => {
    const itemId = uuidv4();
    const now = new Date().toISOString();

    try {
        // Fetch table schema for validation
        // We need to scan for the table since we don't have userId in the tableId
        // Alternative: pass userId or use a GSI. For now, use getTable with userId.
        const tableResult = await dynamo.send(new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk AND SK = :sk',
            ExpressionAttributeValues: {
                ':pk': `USER#${userId}`,
                ':sk': `TABLE#${tableId}`
            }
        }));

        if (!tableResult.Items || tableResult.Items.length === 0) {
            throw new Error('Table not found');
        }

        const table = tableResult.Items[0];

        // Validate data against schema
        const { validateRow } = require('./fieldTypes');
        const validatedData = validateRow(data, table.fields);

        const item = {
            PK: `TABLE#${tableId}`,
            SK: `ITEM#${itemId}`,
            EntityType: 'Item',
            id: itemId,
            table_id: tableId,
            data: validatedData, // Use validated data
            created_at: now,
            updated_at: now,
            created_by: userId,
            updated_by: userId
        };

        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: item
        }));

        return item;
    } catch (error) {
        log.error('DataStore create item error', { tableId, userId, error: error.message, stack: error.stack });

        // Return detailed error for validation failures
        if (error.validationErrors) {
            const validationError = new Error('Validation failed');
            validationError.validationErrors = error.validationErrors;
            throw validationError;
        }

        throw error;
    }
};

/**
 * List all items in a table with pagination
 */
exports.listItems = async (tableId, options = {}) => {
    const { limit = 100, lastKey = null } = options;

    const params = {
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
        FilterExpression: 'EntityType = :entityType',
        ExpressionAttributeValues: {
            ':pk': `TABLE#${tableId}`,
            ':sk': 'ITEM#',
            ':entityType': 'Item'
        },
        Limit: limit
    };

    if (lastKey) {
        params.ExclusiveStartKey = lastKey;
    }

    try {
        const result = await dynamo.send(new QueryCommand(params));

        return {
            items: result.Items || [],
            nextKey: result.LastEvaluatedKey || null,
            count: result.Count
        };
    } catch (error) {
        log.error('DataStore list items error', { tableId, error: error.message, stack: error.stack });
        return [];
    }
};

/**
 * Get a specific item
 */
exports.getItem = async (tableId, itemId) => {
    try {
        const result = await dynamo.send(new GetCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `TABLE#${tableId}`,
                SK: `ITEM#${itemId}`
            }
        }));
        return result.Item || null;
    } catch (error) {
        log.error('DataStore get item error', { tableId, itemId, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * Update an item
 */
exports.updateItem = async (tableId, itemId, dataUpdates, userId) => {
    const now = new Date().toISOString();

    try {
        // Fetch table schema
        const tableResult = await dynamo.send(new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk AND SK = :sk',
            ExpressionAttributeValues: {
                ':pk': `USER#${userId}`,
                ':sk': `TABLE#${tableId}`
            }
        }));

        if (!tableResult.Items || tableResult.Items.length === 0) {
            throw new Error('Table not found');
        }

        const table = tableResult.Items[0];

        // Fetch existing item
        const existing = await exports.getItem(tableId, itemId);
        if (!existing) throw new Error('Item not found');

        // Merge updates with existing data
        const mergedData = { ...existing.data, ...dataUpdates };

        // Validate merged data against schema
        const { validateRow } = require('./fieldTypes');
        const validatedData = validateRow(mergedData, table.fields);

        const newItem = {
            ...existing,
            data: validatedData,
            updated_at: now,
            updated_by: userId
        };

        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: newItem
        }));

        return newItem;
    } catch (error) {
        log.error('DataStore update item error', { tableId, itemId, userId, error: error.message, stack: error.stack });

        // Return detailed error for validation failures
        if (error.validationErrors) {
            const validationError = new Error('Validation failed');
            validationError.validationErrors = error.validationErrors;
            throw validationError;
        }

        throw error;
    }
};

/**
 * Delete an item
 */
exports.deleteItem = async (tableId, itemId) => {
    try {
        await dynamo.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `TABLE#${tableId}`,
                SK: `ITEM#${itemId}`
            }
        }));
        return true;
    } catch (error) {
        log.error('DataStore delete item error', { tableId, itemId, error: error.message, stack: error.stack });
        throw error;
    }
};
