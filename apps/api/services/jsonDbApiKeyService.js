// Simple API Key Service for JSON Database (S3-based)

const AWS = require('aws-sdk');
const crypto = require('crypto');
const s3 = new AWS.S3();

const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';

/**
 * Get API keys path
 */
const getAPIKeysPath = (workspaceId, planType = 'free') => {
    return `workspaces/${planType}/${workspaceId}/database/api_keys.json`;
};

/**
 * Generate API key
 */
const generateAPIKey = () => {
    const randomPart = crypto.randomBytes(16).toString('hex');
    return `db_live_${randomPart}`;
};

/**
 * Get all API keys for workspace
 */
const getAPIKeys = async (workspaceId, planType) => {
    const key = getAPIKeysPath(workspaceId, planType);

    try {
        const result = await s3.getObject({ Bucket: BUCKET_NAME, Key: key }).promise();
        return JSON.parse(result.Body.toString());
    } catch (error) {
        if (error.code === 'NoSuchKey') {
            return { keys: [] };
        }
        throw error;
    }
};

/**
 * Create new API key
 */
const createAPIKey = async (workspaceId, planType, name = 'Default API Key') => {
    const apiKey = generateAPIKey();
    const keysData = await getAPIKeys(workspaceId, planType);

    const newKey = {
        id: Date.now().toString(),
        key: apiKey,
        name,
        workspace_id: workspaceId,
        created_at: new Date().toISOString(),
        last_used: null,
        enabled: true
    };

    keysData.keys.push(newKey);

    const key = getAPIKeysPath(workspaceId, planType);
    await s3.putObject({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(keysData, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256'
    }).promise();

    return newKey;
};

/**
 * Delete API key
 */
const deleteAPIKey = async (workspaceId, planType, keyId) => {
    const keysData = await getAPIKeys(workspaceId, planType);

    const keyIndex = keysData.keys.findIndex(k => k.id === keyId);
    if (keyIndex === -1) {
        throw new Error('API key not found');
    }

    keysData.keys.splice(keyIndex, 1);

    const key = getAPIKeysPath(workspaceId, planType);
    await s3.putObject({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(keysData, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256'
    }).promise();

    return { deleted: true };
};

module.exports = {
    generateAPIKey,
    getAPIKeys,
    createAPIKey,
    deleteAPIKey
};
