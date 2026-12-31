const { dynamo, TABLE_NAME } = require('../config/db');
const { PutCommand, GetCommand, QueryCommand, DeleteCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { v4: uuidv4 } = require('uuid');

/**
 * UI Builder Service
 * Manages UI manifests for GENOFX plugins
 * 
 * database Schema:
 * PK: USER#{userId}
 * SK: UIMANIFEST#{manifestId}
 * 
 * For versions:
 * PK: UIMANIFEST#{manifestId}
 * SK: VERSION#{timestamp}
 */

/**
 * Create a new UI manifest
 */
exports.createManifest = async (userId, manifestData) => {
    const manifestId = uuidv4();
    const now = new Date().toISOString();

    const item = {
        PK: `USER#${userId}`,
        SK: `UIMANIFEST#${manifestId}`,
        EntityType: 'UIManifest',
        id: manifestId,
        owner_id: userId,
        ...manifestData,
        created_at: now,
        updated_at: now
    };

    try {
        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: item
        }));

        // Create initial version
        await exports.createVersion(manifestId, userId, item, 'Initial version');

        return item;
    } catch (error) {
        console.error('[UIBuilder] Create manifest error:', error);
        throw error;
    }
};

/**
 * Get a UI manifest by ID
 */
exports.getManifest = async (userId, manifestId) => {
    try {
        const result = await dynamo.send(new GetCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `UIMANIFEST#${manifestId}`
            }
        }));

        return result.Item || null;
    } catch (error) {
        console.error('[UIBuilder] Get manifest error:', error);
        throw error;
    }
};

/**
 * List all UI manifests for a user
 */
exports.listManifests = async (userId, options = {}) => {
    const { limit = 50, lastKey = null } = options;

    try {
        const params = {
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
            FilterExpression: 'EntityType = :entityType',
            ExpressionAttributeValues: {
                ':pk': `USER#${userId}`,
                ':sk': 'UIMANIFEST#',
                ':entityType': 'UIManifest'
            },
            Limit: limit
        };

        if (lastKey) {
            params.ExclusiveStartKey = lastKey;
        }

        const result = await dynamo.send(new QueryCommand(params));

        return {
            manifests: result.Items || [],
            nextKey: result.LastEvaluatedKey || null,
            count: result.Count
        };
    } catch (error) {
        console.error('[UIBuilder] List manifests error:', error);
        throw error;
    }
};

/**
 * Update a UI manifest
 */
exports.updateManifest = async (userId, manifestId, updates) => {
    const now = new Date().toISOString();

    try {
        // Get current manifest
        const current = await exports.getManifest(userId, manifestId);
        if (!current) {
            throw new Error('Manifest not found');
        }

        // Build update expression
        const updateExpressions = [];
        const expressionAttributeNames = {};
        const expressionAttributeValues = {};

        Object.keys(updates).forEach((key, index) => {
            const attrName = `#attr${index}`;
            const attrValue = `:val${index}`;
            updateExpressions.push(`${attrName} = ${attrValue}`);
            expressionAttributeNames[attrName] = key;
            expressionAttributeValues[attrValue] = updates[key];
        });

        updateExpressions.push('#updated_at = :updated_at');
        expressionAttributeNames['#updated_at'] = 'updated_at';
        expressionAttributeValues[':updated_at'] = now;

        const result = await dynamo.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `UIMANIFEST#${manifestId}`
            },
            UpdateExpression: `SET ${updateExpressions.join(', ')}`,
            ExpressionAttributeNames: expressionAttributeNames,
            ExpressionAttributeValues: expressionAttributeValues,
            ReturnValues: 'ALL_NEW'
        }));

        // Create version snapshot
        const updatedManifest = result.Attributes;
        await exports.createVersion(manifestId, userId, updatedManifest, updates.commitMessage || 'Updated');

        return updatedManifest;
    } catch (error) {
        console.error('[UIBuilder] Update manifest error:', error);
        throw error;
    }
};

/**
 * Delete a UI manifest
 */
exports.deleteManifest = async (userId, manifestId) => {
    try {
        // Delete the manifest
        await dynamo.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `USER#${userId}`,
                SK: `UIMANIFEST#${manifestId}`
            }
        }));

        // Delete all versions (async background process recommended for production)
        const versions = await exports.listVersions(manifestId);
        for (const version of versions.versions) {
            await dynamo.send(new DeleteCommand({
                TableName: TABLE_NAME,
                Key: {
                    PK: `UIMANIFEST#${manifestId}`,
                    SK: version.SK
                }
            }));
        }

        return { success: true };
    } catch (error) {
        console.error('[UIBuilder] Delete manifest error:', error);
        throw error;
    }
};

/**
 * Create a version snapshot
 */
exports.createVersion = async (manifestId, userId, manifestData, message = '') => {
    const timestamp = Date.now();

    const versionItem = {
        PK: `UIMANIFEST#${manifestId}`,
        SK: `VERSION#${timestamp}`,
        EntityType: 'UIManifestVersion',
        manifest_id: manifestId,
        author: userId,
        message,
        timestamp,
        created_at: new Date(timestamp).toISOString(),
        manifest: manifestData
    };

    try {
        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: versionItem
        }));

        return versionItem;
    } catch (error) {
        console.error('[UIBuilder] Create version error:', error);
        throw error;
    }
};

/**
 * List versions for a manifest
 */
exports.listVersions = async (manifestId, options = {}) => {
    const { limit = 50, lastKey = null } = options;

    try {
        const params = {
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
            ExpressionAttributeValues: {
                ':pk': `UIMANIFEST#${manifestId}`,
                ':sk': 'VERSION#'
            },
            ScanIndexForward: false, // Latest first
            Limit: limit
        };

        if (lastKey) {
            params.ExclusiveStartKey = lastKey;
        }

        const result = await dynamo.send(new QueryCommand(params));

        return {
            versions: result.Items || [],
            nextKey: result.LastEvaluatedKey || null,
            count: result.Count
        };
    } catch (error) {
        console.error('[UIBuilder] List versions error:', error);
        throw error;
    }
};

/**
 * Get a specific version
 */
exports.getVersion = async (manifestId, timestamp) => {
    try {
        const result = await dynamo.send(new GetCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `UIMANIFEST#${manifestId}`,
                SK: `VERSION#${timestamp}`
            }
        }));

        return result.Item || null;
    } catch (error) {
        console.error('[UIBuilder] Get version error:', error);
        throw error;
    }
};

/**
 * Rollback to a specific version
 */
exports.rollbackToVersion = async (userId, manifestId, timestamp) => {
    try {
        // Get the version
        const version = await exports.getVersion(manifestId, timestamp);
        if (!version) {
            throw new Error('Version not found');
        }

        // Update the manifest with the version data
        const updates = {
            ...version.manifest,
            commitMessage: `Rolled back to version from ${version.created_at}`
        };
        delete updates.id;
        delete updates.created_at;
        delete updates.updated_at;

        return await exports.updateManifest(userId, manifestId, updates);
    } catch (error) {
        console.error('[UIBuilder] Rollback error:', error);
        throw error;
    }
};
