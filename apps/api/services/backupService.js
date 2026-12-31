// Backup and Restore Service for JSON Database

const AWS = require('aws-sdk');
const s3 = new AWS.S3();
const jsonDbService = require('./jsonDatabaseService');

const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';

/**
 * Get backups path
 */
const getBackupsPath = (workspaceId, planType = 'free') => {
    return `workspaces/${planType}/${workspaceId}/database/backups/`;
};

/**
 * Create full database backup
 */
const createBackup = async (workspaceId, planType, name = null) => {
    try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupName = name || `backup-${timestamp}`;
        const backupKey = `${getBackupsPath(workspaceId, planType)}${backupName}.json`;

        // Get all tables
        const tables = await jsonDbService.listTables(workspaceId, planType);

        // Get metadata
        const metadata = await jsonDbService.getMetadata(workspaceId, planType);

        // Create backup object
        const backup = {
            backup_name: backupName,
            created_at: new Date().toISOString(),
            workspace_id: workspaceId,
            plan_type: planType,
            metadata: metadata,
            tables: []
        };

        // Get all table data
        for (const tableMeta of tables) {
            const table = await jsonDbService.getTable(workspaceId, planType, tableMeta.name);
            backup.tables.push(table);
        }

        // Save backup to S3
        await s3.putObject({
            Bucket: BUCKET_NAME,
            Key: backupKey,
            Body: JSON.stringify(backup, null, 2),
            ContentType: 'application/json',
            ServerSideEncryption: 'AES256',
            Metadata: {
                'workspace-id': workspaceId.toString(),
                'backup-date': backup.created_at,
                'table-count': backup.tables.length.toString()
            }
        }).promise();

        return {
            backup_name: backupName,
            backup_key: backupKey,
            created_at: backup.created_at,
            table_count: backup.tables.length,
            total_records: backup.tables.reduce((sum, t) => sum + t.record_count, 0),
            size_bytes: Buffer.byteLength(JSON.stringify(backup))
        };
    } catch (error) {
        console.error('Backup failed:', error);
        throw error;
    }
};

/**
 * List all backups
 */
const listBackups = async (workspaceId, planType) => {
    const prefix = getBackupsPath(workspaceId, planType);

    try {
        const result = await s3.listObjectsV2({
            Bucket: BUCKET_NAME,
            Prefix: prefix
        }).promise();

        if (!result.Contents || result.Contents.length === 0) {
            return [];
        }

        const backups = result.Contents
            .filter(obj => obj.Key.endsWith('.json'))
            .map(obj => ({
                backup_name: obj.Key.split('/').pop().replace('.json', ''),
                created_at: obj.LastModified,
                size_bytes: obj.Size,
                key: obj.Key
            }))
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        return backups;
    } catch (error) {
        console.error('Failed to list backups:', error);
        return [];
    }
};

/**
 * Restore from backup
 */
const restoreBackup = async (workspaceId, planType, backupName) => {
    const backupKey = `${getBackupsPath(workspaceId, planType)}${backupName}.json`;

    try {
        // Get backup data
        const result = await s3.getObject({ Bucket: BUCKET_NAME, Key: backupKey }).promise();
        const backup = JSON.parse(result.Body.toString());

        // Clear existing database (optional - could also merge)
        // For now, we'll restore by recreating tables

        const restoredTables = [];

        // Restore each table
        for (const table of backup.tables) {
            try {
                // Delete existing table if it exists
                try {
                    await jsonDbService.deleteTable(workspaceId, planType, table.name);
                } catch (e) {
                    // Table doesn't exist, that's fine
                }

                // Create table with backup data
                await jsonDbService.createTable(
                    workspaceId,
                    planType,
                    table.name,
                    table.schema,
                    table.records
                );

                restoredTables.push(table.name);
            } catch (error) {
                console.error(`Failed to restore table ${table.name}:`, error);
            }
        }

        return {
            restored: true,
            backup_name: backupName,
            tables_restored: restoredTables.length,
            tables: restoredTables
        };
    } catch (error) {
        console.error('Restore failed:', error);
        throw error;
    }
};

/**
 * Delete backup
 */
const deleteBackup = async (workspaceId, planType, backupName) => {
    const backupKey = `${getBackupsPath(workspaceId, planType)}${backupName}.json`;

    try {
        await s3.deleteObject({ Bucket: BUCKET_NAME, Key: backupKey }).promise();
        return { deleted: true, backup_name: backupName };
    } catch (error) {
        console.error('Failed to delete backup:', error);
        throw error;
    }
};

/**
 * Download backup
 */
const downloadBackup = async (workspaceId, planType, backupName) => {
    const backupKey = `${getBackupsPath(workspaceId, planType)}${backupName}.json`;

    try {
        const result = await s3.getObject({ Bucket: BUCKET_NAME, Key: backupKey }).promise();
        return result.Body.toString();
    } catch (error) {
        console.error('Failed to download backup:', error);
        throw error;
    }
};

module.exports = {
    createBackup,
    listBackups,
    restoreBackup,
    deleteBackup,
    downloadBackup
};
