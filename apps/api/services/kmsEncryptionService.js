// ── data-store stub (DataStore removed — use RDS via db.query()) ──
const _noopClient = { send: async () => ({}) };
const dynamo = _noopClient;
const dataStore = { put: async () => ({}), get: async () => ({}), update: async () => ({}), delete: async () => ({}), query: async () => ({ Items: [] }), scan: async () => ({ Items: [] }) };
// KMS Envelope Encryption Service
// AWS KMS-based encryption for workspace data with key rotation

// aws-sdk removed
const crypto = require('crypto');
const kms = new AWS.KMS();


// Master key ARN (change to your KMS key)
const KMS_MASTER_KEY_ID = process.env.KMS_MASTER_KEY_ID || 'alias/genofx-master-key';

// Data key cache for performance (cache DEKs for 5 minutes)
const dataKeyCache = new Map();
const DATA_KEY_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Generate data encryption key (DEK) using KMS
 */
async function generateDataKey() {
  try {
    const result = await kms.generateDataKey({
      KeyId: KMS_MASTER_KEY_ID,
      KeySpec: 'AES_256'
    }).promise();

    return {
      plaintextKey: result.Plaintext, // Use for encryption
      encryptedKey: result.CiphertextBlob, // Store with data
      keyId: KMS_MASTER_KEY_ID
    };
  } catch (error) {
    console.error('KMS generate data key error:', error);
    throw new Error('Failed to generate encryption key');
  }
}

/**
 * Decrypt data encryption key using KMS
 */
async function decryptDataKey(encryptedKey) {
  try {
    const result = await kms.decrypt({
      CiphertextBlob: encryptedKey
    }).promise();

    return result.Plaintext;
  } catch (error) {
    console.error('KMS decrypt data key error:', error);
    throw new Error('Failed to decrypt data key');
  }
}

/**
 * Get or generate cached data key
 */
async function getCachedDataKey(cacheKey = 'default') {
  const cached = dataKeyCache.get(cacheKey);
  
  if (cached && Date.now() < cached.expiresAt) {
    return cached.dataKey;
  }

  const dataKey = await generateDataKey();
  
  dataKeyCache.set(cacheKey, {
    dataKey,
    expiresAt: Date.now() + DATA_KEY_TTL
  });

  return dataKey;
}

/**
 * Encrypt data using AES-256-GCM with envelope encryption
 */
async function encryptData(plaintext, context = {}) {
  if (!plaintext) {
    throw new Error('Plaintext is required');
  }

  // Convert to buffer if string
  const plaintextBuffer = Buffer.isBuffer(plaintext) 
    ? plaintext 
    : Buffer.from(JSON.stringify(plaintext), 'utf-8');

  // Get or generate data key
  const dataKey = await getCachedDataKey();

  // Generate IV (initialization vector)
  const iv = crypto.randomBytes(16);

  // Create cipher
  const cipher = crypto.createCipheriv('aes-256-gcm', dataKey.plaintextKey, iv);

  // Encrypt data
  const encryptedData = Buffer.concat([
    cipher.update(plaintextBuffer),
    cipher.final()
  ]);

  // Get authentication tag
  const authTag = cipher.getAuthTag();

  // Return encrypted package
  return {
    ciphertext: encryptedData.toString('base64'),
    encryptedDataKey: dataKey.encryptedKey.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    algorithm: 'aes-256-gcm',
    context,
    encryptedAt: new Date().toISOString()
  };
}

/**
 * Decrypt data using envelope encryption
 */
async function decryptData(encryptedPackage) {
  if (!encryptedPackage || !encryptedPackage.ciphertext) {
    throw new Error('Invalid encrypted package');
  }

  try {
    // Decrypt the data key
    const encryptedKeyBuffer = Buffer.from(encryptedPackage.encryptedDataKey, 'base64');
    const plaintextKey = await decryptDataKey(encryptedKeyBuffer);

    // Prepare decryption
    const iv = Buffer.from(encryptedPackage.iv, 'base64');
    const authTag = Buffer.from(encryptedPackage.authTag, 'base64');
    const ciphertext = Buffer.from(encryptedPackage.ciphertext, 'base64');

    // Create decipher
    const decipher = crypto.createDecipheriv('aes-256-gcm', plaintextKey, iv);
    decipher.setAuthTag(authTag);

    // Decrypt data
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]);

    // Parse JSON if possible
    try {
      return JSON.parse(decrypted.toString('utf-8'));
    } catch (e) {
      return decrypted;
    }
  } catch (error) {
    console.error('Decryption error:', error);
    throw new Error('Failed to decrypt data');
  }
}

/**
 * Encrypt workspace-scoped data
 */
async function encryptWorkspaceData(workspaceId, data, dataType = 'generic') {
  const context = {
    workspaceId,
    dataType,
    version: '1.0'
  };

  const encrypted = await encryptData(data, context);

  // Store encryption metadata
  await dataStore.put({
    TableName: 'genofx-encryption-keys',
    Item: {
      keyId: `${workspaceId}:${dataType}:${Date.now()}`,
      workspaceId,
      dataType,
      encryptedDataKey: encrypted.encryptedDataKey,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      algorithm: encrypted.algorithm,
      createdAt: encrypted.encryptedAt,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString() // 90 days
    }
  }).promise();

  return encrypted;
}

/**
 * Decrypt workspace-scoped data
 */
async function decryptWorkspaceData(workspaceId, encryptedPackage) {
  // Verify workspace context
  if (encryptedPackage.context?.workspaceId !== workspaceId) {
    throw new Error('Workspace ID mismatch - unauthorized decryption attempt');
  }

  return await decryptData(encryptedPackage);
}

/**
 * Encrypt sensitive fields in an object
 */
async function encryptFields(obj, fieldsToEncrypt = []) {
  const encrypted = { ...obj };

  for (const field of fieldsToEncrypt) {
    if (obj[field] !== undefined && obj[field] !== null) {
      encrypted[`${field}_encrypted`] = await encryptData(obj[field]);
      delete encrypted[field]; // Remove plaintext
    }
  }

  return encrypted;
}

/**
 * Decrypt sensitive fields in an object
 */
async function decryptFields(obj, fieldsToDecrypt = []) {
  const decrypted = { ...obj };

  for (const field of fieldsToDecrypt) {
    const encryptedField = `${field}_encrypted`;
    if (obj[encryptedField]) {
      decrypted[field] = await decryptData(obj[encryptedField]);
      delete decrypted[encryptedField]; // Remove encrypted version
    }
  }

  return decrypted;
}

/**
 * Rotate data encryption key
 */
async function rotateDataKey(workspaceId, oldEncryptedPackage) {
  // Decrypt with old key
  const plaintext = await decryptWorkspaceData(workspaceId, oldEncryptedPackage);

  // Re-encrypt with new key
  return await encryptWorkspaceData(
    workspaceId, 
    plaintext, 
    oldEncryptedPackage.context?.dataType || 'generic'
  );
}

/**
 * Create KMS master key (one-time setup)
 */
async function createMasterKey(description = 'GenOfX Master Encryption Key') {
  try {
    const result = await kms.createKey({
      Description: description,
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      MultiRegion: false,
      KeySpec: 'SYMMETRIC_DEFAULT',
      Tags: [
        { TagKey: 'Application', TagValue: 'GenOfX' },
        { TagKey: 'Environment', TagValue: process.env.NODE_ENV || 'development' }
      ]
    }).promise();

    console.log('KMS Master Key created:', result.KeyMetadata.KeyId);

    // Create alias
    await kms.createAlias({
      AliasName: 'alias/genofx-master-key',
      TargetKeyId: result.KeyMetadata.KeyId
    }).promise();

    console.log('KMS Alias created: alias/genofx-master-key');

    return result.KeyMetadata;
  } catch (error) {
    if (error.code === 'AlreadyExistsException') {
      console.log('KMS key already exists');
      return null;
    }
    throw error;
  }
}

/**
 * Enable automatic key rotation
 */
async function enableKeyRotation(keyId = KMS_MASTER_KEY_ID) {
  try {
    await kms.enableKeyRotation({
      KeyId: keyId
    }).promise();

    console.log('KMS automatic key rotation enabled');
    return true;
  } catch (error) {
    console.error('Failed to enable key rotation:', error);
    return false;
  }
}

/**
 * Get key rotation status
 */
async function getKeyRotationStatus(keyId = KMS_MASTER_KEY_ID) {
  try {
    const result = await kms.getKeyRotationStatus({
      KeyId: keyId
    }).promise();

    return {
      enabled: result.KeyRotationEnabled,
      keyId
    };
  } catch (error) {
    console.error('Failed to get rotation status:', error);
    return { enabled: false, error: error.message };
  }
}

/**
 * Encrypt database credentials
 */
async function encryptDatabaseCredentials(credentials) {
  return await encryptData({
    username: credentials.username,
    password: credentials.password,
    host: credentials.host,
    port: credentials.port,
    database: credentials.database
  }, { type: 'database_credentials' });
}

/**
 * Decrypt database credentials
 */
async function decryptDatabaseCredentials(encryptedPackage) {
  return await decryptData(encryptedPackage);
}

/**
 * Encrypt API keys
 */
async function encryptAPIKey(workspaceId, apiKey, metadata = {}) {
  return await encryptWorkspaceData(workspaceId, {
    apiKey,
    metadata,
    createdAt: new Date().toISOString()
  }, 'api_key');
}

/**
 * Decrypt API keys
 */
async function decryptAPIKey(workspaceId, encryptedPackage) {
  const decrypted = await decryptWorkspaceData(workspaceId, encryptedPackage);
  return decrypted.apiKey;
}

/**
 * Encrypt user PII (Personally Identifiable Information)
 */
async function encryptPII(userId, piiData) {
  const fieldsToEncrypt = [
    'email',
    'phone',
    'address',
    'ssn',
    'creditCard',
    'bankAccount'
  ];

  const encrypted = {};
  
  for (const [key, value] of Object.entries(piiData)) {
    if (fieldsToEncrypt.includes(key) && value) {
      encrypted[`${key}_encrypted`] = await encryptData(value, {
        userId,
        field: key,
        type: 'pii'
      });
    } else {
      encrypted[key] = value;
    }
  }

  return encrypted;
}

/**
 * Decrypt user PII
 */
async function decryptPII(userId, encryptedData) {
  const decrypted = {};

  for (const [key, value] of Object.entries(encryptedData)) {
    if (key.endsWith('_encrypted')) {
      const originalKey = key.replace('_encrypted', '');
      
      // Verify user ID matches
      if (value.context?.userId !== userId) {
        throw new Error('User ID mismatch - unauthorized access to PII');
      }
      
      decrypted[originalKey] = await decryptData(value);
    } else {
      decrypted[key] = value;
    }
  }

  return decrypted;
}

/**
 * Batch encrypt multiple items
 */
async function batchEncrypt(items, options = {}) {
  const { workspaceId, dataType = 'batch' } = options;

  const encrypted = await Promise.all(
    items.map(item => 
      workspaceId 
        ? encryptWorkspaceData(workspaceId, item, dataType)
        : encryptData(item)
    )
  );

  return encrypted;
}

/**
 * Batch decrypt multiple items
 */
async function batchDecrypt(encryptedItems, options = {}) {
  const { workspaceId } = options;

  const decrypted = await Promise.all(
    encryptedItems.map(item => 
      workspaceId 
        ? decryptWorkspaceData(workspaceId, item)
        : decryptData(item)
    )
  );

  return decrypted;
}

/**
 * Clear data key cache (force new key generation)
 */
function clearKeyCache() {
  dataKeyCache.clear();
  console.log('Data key cache cleared');
}

/**
 * Get encryption statistics
 */
function getEncryptionStats() {
  return {
    cachedKeys: dataKeyCache.size,
    cacheEntries: Array.from(dataKeyCache.entries()).map(([key, value]) => ({
      key,
      expiresIn: value.expiresAt - Date.now(),
      expired: Date.now() >= value.expiresAt
    }))
  };
}

module.exports = {
  // Core encryption
  encryptData,
  decryptData,
  generateDataKey,
  decryptDataKey,
  
  // Workspace encryption
  encryptWorkspaceData,
  decryptWorkspaceData,
  
  // Field-level encryption
  encryptFields,
  decryptFields,
  
  // Key management
  rotateDataKey,
  createMasterKey,
  enableKeyRotation,
  getKeyRotationStatus,
  
  // Specialized encryption
  encryptDatabaseCredentials,
  decryptDatabaseCredentials,
  encryptAPIKey,
  decryptAPIKey,
  encryptPII,
  decryptPII,
  
  // Batch operations
  batchEncrypt,
  batchDecrypt,
  
  // Cache management
  clearKeyCache,
  getEncryptionStats
};
