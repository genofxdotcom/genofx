// JSON Database Service - S3-backed document database
// Stores tables as JSON files in S3, counts toward workspace storage quota

const { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const webhookService = require('./webhookService');

const s3 = new S3Client({
    region: process.env.AWS_REGION || 'ap-south-1',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
});

const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';

// Helper to convert stream to string
const streamToString = (stream) =>
    new Promise((resolve, reject) => {
        const chunks = [];
        stream.on("data", (chunk) => chunks.push(chunk));
        stream.on("error", reject);
        stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });

/**
 * Get database path for workspace
 */
const getDatabasePath = (workspaceId, planType = 'free') => {
    return `workspaces/${planType}/${workspaceId}/database/`;
};

/**
 * Get table file key
 */
const getTableKey = (workspaceId, planType, tableName) => {
    return `${getDatabasePath(workspaceId, planType)}tables/${tableName}.json`;
};

/**
 * Get metadata file key
 */
const getMetadataKey = (workspaceId, planType) => {
    return `${getDatabasePath(workspaceId, planType)}metadata.json`;
};

// ==================== METADATA OPERATIONS ====================

/**
 * Get or create database metadata
 */
const getMetadata = async (workspaceId, planType) => {
    const key = getMetadataKey(workspaceId, planType);

    try {
        const command = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key });
        const result = await s3.send(command);
        const body = await streamToString(result.Body);
        return JSON.parse(body);
    } catch (error) {
        if (error.name === 'NoSuchKey' || error.Code === 'NoSuchKey') {
            // Create initial metadata
            const metadata = {
                workspace_id: workspaceId,
                tables: [],
                total_size_bytes: 0,
                total_records: 0,
                created_at: new Date().toISOString(),
                last_modified: new Date().toISOString()
            };
            await updateMetadata(workspaceId, planType, metadata);
            return metadata;
        }
        throw error;
    }
};

/**
 * Update database metadata
 */
const updateMetadata = async (workspaceId, planType, metadata) => {
    const key = getMetadataKey(workspaceId, planType);
    metadata.last_modified = new Date().toISOString();

    const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(metadata, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256'
    });
    await s3.send(command);

    return metadata;
};

// ==================== TABLE OPERATIONS ====================

/**
 * Create a new table
 */
const createTable = async (workspaceId, planType, tableName, schema = {}, initialRecords = []) => {
    const key = getTableKey(workspaceId, planType, tableName);

    // Check if table already exists
    try {
        await s3.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
        throw new Error(`Table '${tableName}' already exists`);
    } catch (error) {
        // If not found, proceed. If other error (and not 'already exists'), throw.
        if (error.name !== 'NotFound' && error.name !== 'NoSuchKey' && !error.message.includes('already exists')) {
            throw error;
        }
    }

    // Create table structure
    const table = {
        name: tableName,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        schema: schema,
        indexes: schema.id ? ['id'] : [],
        records: initialRecords,
        record_count: initialRecords.length
    };

    // Save to S3
    const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(table, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256',
        Metadata: {
            'table-name': tableName,
            'workspace-id': workspaceId.toString(),
            'record-count': initialRecords.length.toString()
        }
    });
    await s3.send(command);

    // Update metadata
    const metadata = await getMetadata(workspaceId, planType);
    const tableSize = Buffer.byteLength(JSON.stringify(table));

    metadata.tables.push({
        name: tableName,
        record_count: initialRecords.length,
        size_bytes: tableSize,
        created_at: table.created_at,
        last_modified: table.updated_at
    });

    metadata.total_size_bytes += tableSize;
    metadata.total_records += initialRecords.length;

    await updateMetadata(workspaceId, planType, metadata);

    return table;
};

/**
 * Get table data
 */
const getTable = async (workspaceId, planType, tableName) => {
    const key = getTableKey(workspaceId, planType, tableName);

    try {
        const command = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key });
        const result = await s3.send(command);
        const body = await streamToString(result.Body);
        return JSON.parse(body);
    } catch (error) {
        if (error.name === 'NoSuchKey' || error.Code === 'NoSuchKey') {
            throw new Error(`Table '${tableName}' not found`);
        }
        throw error;
    }
};

/**
 * List all tables
 */
const listTables = async (workspaceId, planType) => {
    const metadata = await getMetadata(workspaceId, planType);
    return metadata.tables;
};

/**
 * Delete table
 */
const deleteTable = async (workspaceId, planType, tableName) => {
    const key = getTableKey(workspaceId, planType, tableName);

    // Get table to update metadata
    const table = await getTable(workspaceId, planType, tableName);

    // Delete from S3
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: key }));

    // Update metadata
    const metadata = await getMetadata(workspaceId, planType);
    const tableIndex = metadata.tables.findIndex(t => t.name === tableName);

    if (tableIndex > -1) {
        const deletedTable = metadata.tables[tableIndex];
        metadata.total_size_bytes -= deletedTable.size_bytes;
        metadata.total_records -= deletedTable.record_count;
        metadata.tables.splice(tableIndex, 1);
        await updateMetadata(workspaceId, planType, metadata);
    }

    return { deleted: true, tableName };
};

// ==================== RECORD OPERATIONS ====================

/**
 * Create record
 */
const createRecord = async (workspaceId, planType, tableName, record, user = null) => {
    const table = await getTable(workspaceId, planType, tableName);

    // Auto-generate ID if not provided
    if (!record.id && table.schema.id) {
        const maxId = table.records.reduce((max, r) => Math.max(max, r.id || 0), 0);
        record.id = maxId + 1;
    }

    // System Fields Automation
    const now = new Date().toISOString();
    const userId = user ? (user.id || user.username || user.email) : 'system';

    // Set Created fields (only if not already set, e.g. import)
    if (!record.created_at) record.created_at = now;
    if (!record.created_by) record.created_by = userId;

    // Set Updated fields
    record.updated_at = now;
    record.updated_by = userId;

    // Add record
    table.records.push(record);
    table.record_count = table.records.length;
    table.updated_at = new Date().toISOString();

    // Update (overwrite) table file
    await updateTableFile(workspaceId, planType, tableName, table);

    // Trigger Webhook
    webhookService.trigger('ON_CREATE', tableName, record).catch(err => console.error(err));

    return record;
};

/**
 * Get records with optional filtering
 */
const getRecords = async (workspaceId, planType, tableName, filter = {}, options = {}) => {
    const table = await getTable(workspaceId, planType, tableName);

    let records = table.records;

    // Apply filters
    if (filter && Object.keys(filter).length > 0) {
        records = records.filter(record => {
            for (const [key, value] of Object.entries(filter)) {
                if (record[key] !== value) return false;
            }
            return true;
        });
    }

    // Apply sorting
    if (options.sortBy) {
        const order = options.sortOrder === 'desc' ? -1 : 1;
        records.sort((a, b) => {
            if (a[options.sortBy] < b[options.sortBy]) return -1 * order;
            if (a[options.sortBy] > b[options.sortBy]) return 1 * order;
            return 0;
        });
    }

    // Apply pagination
    const limit = options.limit || 100;
    const offset = options.offset || 0;
    const paginatedRecords = records.slice(offset, offset + limit);

    return {
        records: paginatedRecords,
        total: records.length,
        offset,
        limit
    };
};

/**
 * Update record (overwrites table file)
 */
const updateRecord = async (workspaceId, planType, tableName, recordId, updates, user = null) => {
    const table = await getTable(workspaceId, planType, tableName);

    const recordIndex = table.records.findIndex(r => r.id === recordId);
    if (recordIndex === -1) {
        throw new Error(`Record with id ${recordId} not found`);
    }

    // Update record
    const now = new Date().toISOString();
    const userId = user ? (user.id || user.username || user.email) : 'system';

    table.records[recordIndex] = {
        ...table.records[recordIndex],
        ...updates,
        updated_at: now,
        updated_by: userId
    };
    table.updated_at = now;

    // Update (overwrite) table file
    await updateTableFile(workspaceId, planType, tableName, table);

    // Trigger Webhook
    webhookService.trigger('ON_UPDATE', tableName, table.records[recordIndex]).catch(err => console.error(err));

    return table.records[recordIndex];
};

/**
 * Delete record
 */
const deleteRecord = async (workspaceId, planType, tableName, recordId) => {
    const table = await getTable(workspaceId, planType, tableName);

    const recordIndex = table.records.findIndex(r => r.id === recordId);
    if (recordIndex === -1) {
        throw new Error(`Record with id ${recordId} not found`);
    }

    // Remove record
    table.records.splice(recordIndex, 1);
    table.record_count = table.records.length;
    table.updated_at = new Date().toISOString();

    // Update (overwrite) table file
    await updateTableFile(workspaceId, planType, tableName, table);

    // Trigger Webhook
    webhookService.trigger('ON_DELETE', tableName, { id: recordId }).catch(err => console.error(err));

    return { deleted: true, recordId };
};

/**
 * Helper: Update table file in S3 (overwrites)
 */
const updateTableFile = async (workspaceId, planType, tableName, table) => {
    const key = getTableKey(workspaceId, planType, tableName);
    const tableSize = Buffer.byteLength(JSON.stringify(table));

    const command = new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(table, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256',
        Metadata: {
            'table-name': tableName,
            'workspace-id': workspaceId.toString(),
            'record-count': table.record_count.toString()
        }
    });
    await s3.send(command);

    // Update metadata
    const metadata = await getMetadata(workspaceId, planType);
    const tableMetaIndex = metadata.tables.findIndex(t => t.name === tableName);

    if (tableMetaIndex > -1) {
        const oldSize = metadata.tables[tableMetaIndex].size_bytes;
        const oldCount = metadata.tables[tableMetaIndex].record_count;

        metadata.tables[tableMetaIndex].size_bytes = tableSize;
        metadata.tables[tableMetaIndex].record_count = table.record_count;
        metadata.tables[tableMetaIndex].last_modified = table.updated_at;

        metadata.total_size_bytes += (tableSize - oldSize);
        metadata.total_records += (table.record_count - oldCount);

        await updateMetadata(workspaceId, planType, metadata);
    }
};

// ==================== BULK OPERATIONS ====================

/**
 * Import data (JSON array)
 */
const importData = async (workspaceId, planType, tableName, records, mode = 'append') => {
    const table = await getTable(workspaceId, planType, tableName);

    if (mode === 'replace') {
        table.records = records;
    } else if (mode === 'append') {
        table.records.push(...records);
    } else if (mode === 'upsert') {
        // Upsert based on ID
        records.forEach(newRecord => {
            const existingIndex = table.records.findIndex(r => r.id === newRecord.id);
            if (existingIndex > -1) {
                table.records[existingIndex] = newRecord;
            } else {
                table.records.push(newRecord);
            }
        });
    }

    table.record_count = table.records.length;
    table.updated_at = new Date().toISOString();

    await updateTableFile(workspaceId, planType, tableName, table);

    return { imported: records.length, total: table.record_count };
};

/**
 * Export table data
 */
const exportTable = async (workspaceId, planType, tableName) => {
    const table = await getTable(workspaceId, planType, tableName);
    return table;
};

// ==================== STATISTICS ====================

/**
 * Get database statistics
 */
const getDatabaseStats = async (workspaceId, planType) => {
    const metadata = await getMetadata(workspaceId, planType);

    return {
        table_count: metadata.tables.length,
        total_records: metadata.total_records,
        total_size_bytes: metadata.total_size_bytes,
        total_size_formatted: formatBytes(metadata.total_size_bytes),
        tables: metadata.tables,
        created_at: metadata.created_at,
        last_modified: metadata.last_modified
    };
};

/**
 * Format bytes to human-readable
 */
const formatBytes = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

module.exports = {
    // Table operations
    createTable,
    getTable,
    listTables,
    deleteTable,

    // Record operations
    createRecord,
    getRecords,
    updateRecord,
    deleteRecord,

    // Bulk operations
    importData,
    exportTable,

    // Stats
    getDatabaseStats,
    getMetadata
};
