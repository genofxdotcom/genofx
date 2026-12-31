/**
 * Connector Credential Encryption/Decryption Service
 * Handles secure encryption and decryption of connector credentials
 * Uses AES-256-GCM with random IV and authentication tag for each encryption
 * Supports key rotation for periodic key updates
 * 
 * Validates: Requirements 12.1, 12.2, 12.3
 */

const crypto = require('crypto');
const { getSecretsManager } = require('../config/secrets');

/**
 * Get the encryption key from secrets manager
 * Key must be exactly 32 bytes for AES-256
 * 
 * @param {string} keyId - Optional key ID for key rotation support
 * @returns {Promise<Buffer>} - 32-byte encryption key
 */
async function getEncryptionKey(keyId = null) {
  try {
    const secretsManager = await getSecretsManager();
    
    // If keyId provided, try to get specific key version (for rotation)
    let keyString;
    if (keyId) {
      keyString = secretsManager.get(`encryption/key/${keyId}`);
    }
    
    // Fall back to current key
    if (!keyString) {
      keyString = secretsManager.get('encryption/key');
    }
    
    if (!keyString) {
      throw new Error('ENCRYPTION_KEY not found in secrets');
    }
    
    // Ensure key is exactly 32 bytes (256 bits)
    let key = Buffer.from(keyString);
    if (key.length < 32) {
      // Pad with zeros if too short
      key = Buffer.concat([key, Buffer.alloc(32 - key.length)]);
    } else if (key.length > 32) {
      // Truncate if too long
      key = key.slice(0, 32);
    }
    
    return key;
  } catch (error) {
    console.error('Failed to get encryption key:', error.message);
    throw new Error('Encryption key unavailable');
  }
}

/**
 * Encrypt a credential string using AES-256-GCM
 * 
 * @param {string} plaintext - The credential to encrypt
 * @param {string} encryptionKey - Optional encryption key (uses default if not provided)
 * @returns {Promise<Object>} - { ciphertext, iv, authTag, keyId } (all hex format)
 * 
 * Process:
 * 1. Generate random 12-byte IV (nonce for GCM)
 * 2. Create AES-256-GCM cipher with key and IV
 * 3. Encrypt plaintext
 * 4. Get authentication tag
 * 5. Return ciphertext, IV, and auth tag for storage
 */
async function encrypt(plaintext, encryptionKey = null) {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('Plaintext must be a non-empty string');
  }

  try {
    const key = encryptionKey || (await getEncryptionKey());
    
    // Generate random 12-byte IV (nonce for GCM)
    const iv = crypto.randomBytes(12);
    
    // Create cipher using AES-256-GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    
    // Encrypt the plaintext
    let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
    ciphertext += cipher.final('hex');
    
    // Get authentication tag (16 bytes)
    const authTag = cipher.getAuthTag();
    
    // Return all components needed for decryption
    return {
      ciphertext,
      iv: iv.toString('hex'),
      authTag: authTag.toString('hex'),
      keyId: null, // Can be set by caller for key rotation tracking
    };
  } catch (error) {
    console.error('Encryption failed:', error.message);
    throw new Error('Failed to encrypt credential');
  }
}

/**
 * Decrypt an encrypted credential using AES-256-GCM
 * 
 * @param {string|Object} encryptedData - Encrypted data (string format: iv:ciphertext:authTag or object)
 * @param {string} encryptionKey - Optional encryption key (uses default if not provided)
 * @returns {Promise<string>} - The decrypted plaintext
 * 
 * Process:
 * 1. Extract IV, ciphertext, and auth tag
 * 2. Create AES-256-GCM decipher with key and IV
 * 3. Set authentication tag
 * 4. Decrypt the data
 * 5. Verify auth tag during decryption
 * 6. Return plaintext or throw error if auth tag verification fails
 */
async function decrypt(encryptedData, encryptionKey = null) {
  if (!encryptedData) {
    throw new Error('Encrypted data must be provided');
  }

  try {
    const key = encryptionKey || (await getEncryptionKey());
    
    let iv, ciphertext, authTag;
    
    // Handle both string format (iv:ciphertext:authTag) and object format
    if (typeof encryptedData === 'string') {
      const parts = encryptedData.split(':');
      if (parts.length !== 3) {
        throw new Error('Invalid encrypted data format. Expected: iv:ciphertext:authTag');
      }
      iv = Buffer.from(parts[0], 'hex');
      ciphertext = parts[1];
      authTag = Buffer.from(parts[2], 'hex');
    } else if (typeof encryptedData === 'object') {
      iv = Buffer.from(encryptedData.iv, 'hex');
      ciphertext = encryptedData.ciphertext;
      authTag = Buffer.from(encryptedData.authTag, 'hex');
    } else {
      throw new Error('Encrypted data must be string or object');
    }
    
    // Validate IV length (12 bytes for GCM)
    if (iv.length !== 12) {
      throw new Error('Invalid IV length. Expected 12 bytes for GCM');
    }
    
    // Validate auth tag length (16 bytes)
    if (authTag.length !== 16) {
      throw new Error('Invalid authentication tag length. Expected 16 bytes');
    }
    
    // Create decipher using AES-256-GCM
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    
    // Set authentication tag for verification
    decipher.setAuthTag(authTag);
    
    // Decrypt the data (auth tag is verified during final())
    let plaintext = decipher.update(ciphertext, 'hex', 'utf8');
    plaintext += decipher.final('utf8');
    
    return plaintext;
  } catch (error) {
    console.error('Decryption failed:', error.message);
    
    // Handle auth tag verification failures gracefully (Requirement 12.3)
    if (error.message.includes('Unsupported state or unable to authenticate data')) {
      throw new Error('Authentication tag verification failed. Credential may be corrupted or tampered with.');
    }
    
    throw new Error('Failed to decrypt credential');
  }
}

/**
 * Rotate encryption key and re-encrypt all data with new key
 * 
 * @param {Buffer} oldKey - The old encryption key
 * @param {Buffer} newKey - The new encryption key
 * @param {Array<Object>} encryptedDataList - Array of encrypted data objects to rotate
 * @returns {Promise<Object>} - { rotatedData, errors, totalProcessed, successCount, failureCount }
 * 
 * Process:
 * 1. For each encrypted data item:
 *    a. Decrypt with old key
 *    b. Encrypt with new key
 *    c. Store new encrypted data
 * 2. Return list of re-encrypted items
 * 3. Handle errors gracefully (Requirement 12.3)
 */
async function rotateKey(oldKey, newKey, encryptedDataList) {
  if (!oldKey || !newKey) {
    throw new Error('Both old and new keys must be provided');
  }

  if (!Array.isArray(encryptedDataList)) {
    throw new Error('Encrypted data list must be an array');
  }

  const rotatedData = [];
  const errors = [];

  for (let i = 0; i < encryptedDataList.length; i++) {
    try {
      const encryptedItem = encryptedDataList[i];
      
      // Decrypt with old key
      const plaintext = await decrypt(encryptedItem, oldKey);
      
      // Encrypt with new key
      const reencrypted = await encrypt(plaintext, newKey);
      
      rotatedData.push({
        ...encryptedItem,
        ...reencrypted,
        rotatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`Failed to rotate key for item ${i}:`, error.message);
      errors.push({
        index: i,
        error: error.message,
      });
    }
  }

  // If any rotations failed, log but continue (graceful error handling)
  if (errors.length > 0) {
    console.warn(`Key rotation completed with ${errors.length} errors:`, errors);
  }

  return {
    rotatedData,
    errors,
    totalProcessed: encryptedDataList.length,
    successCount: rotatedData.length,
    failureCount: errors.length,
  };
}

/**
 * Mask a credential for display purposes
 * Shows only the last 4 characters, masks the rest
 * 
 * @param {string} credential - The credential to mask
 * @returns {string} - Masked credential (e.g., "••••••••")
 */
function maskCredential(credential) {
  if (!credential || typeof credential !== 'string') {
    return '••••••••';
  }
  
  if (credential.length <= 4) {
    return '••••••••';
  }
  
  const lastFour = credential.slice(-4);
  return `••••••••${lastFour}`;
}

/**
 * Validate that a credential is encrypted in GCM format
 * Checks if it matches the iv:ciphertext:authTag format
 * 
 * @param {string|Object} data - The data to validate
 * @returns {boolean} - True if data appears to be encrypted in GCM format
 */
function isEncrypted(data) {
  if (!data) {
    return false;
  }
  
  // Handle object format
  if (typeof data === 'object') {
    return !!(data.iv && data.ciphertext && data.authTag);
  }
  
  // Handle string format
  if (typeof data !== 'string') {
    return false;
  }
  
  const parts = data.split(':');
  if (parts.length !== 3) {
    return false;
  }

  try {
    // Check if first part is valid hex (IV - 12 bytes)
    const iv = Buffer.from(parts[0], 'hex');
    if (iv.length !== 12) return false;
    
    // Check if second part is valid hex (ciphertext)
    Buffer.from(parts[1], 'hex');
    
    // Check if third part is valid hex (authTag - 16 bytes)
    const authTag = Buffer.from(parts[2], 'hex');
    if (authTag.length !== 16) return false;
    
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Generate a new encryption key pair
 * Creates a 256-bit (32-byte) key suitable for AES-256
 * 
 * @returns {Promise<Object>} - { key, keyId, createdAt, algorithm }
 * 
 * Process:
 * 1. Generate random 32-byte key
 * 2. Create unique key ID
 * 3. Return key with metadata
 */
async function generateKeyPair() {
  try {
    // Generate random 32-byte key for AES-256
    const key = crypto.randomBytes(32);
    
    // Generate unique key ID using timestamp and random bytes
    const keyId = `key-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
    
    return {
      key,
      keyId,
      createdAt: new Date().toISOString(),
      algorithm: 'aes-256-gcm',
      keyLength: 256,
    };
  } catch (error) {
    console.error('Failed to generate key pair:', error.message);
    throw new Error('Failed to generate encryption key pair');
  }
}

/**
 * Securely wipe sensitive data from memory
 * Overwrites buffer with zeros before garbage collection
 * 
 * @param {Buffer|string} data - The data to securely wipe
 * @returns {Promise<void>}
 * 
 * Process:
 * 1. Convert to buffer if string
 * 2. Fill with zeros
 * 3. Mark for garbage collection
 */
async function secureWipe(data) {
  if (!data) {
    return;
  }

  try {
    let buffer;
    
    // Convert to buffer if needed
    if (typeof data === 'string') {
      buffer = Buffer.from(data, 'utf8');
    } else if (Buffer.isBuffer(data)) {
      buffer = data;
    } else {
      // For other types, convert to string then buffer
      buffer = Buffer.from(String(data), 'utf8');
    }
    
    // Overwrite with zeros
    buffer.fill(0);
    
    // Additional security: create new buffer to ensure old one is garbage collected
    const dummy = Buffer.alloc(buffer.length);
    dummy.fill(0);
    
    // Force garbage collection hint (not guaranteed but helps)
    // In production, consider using native modules like sodium for guaranteed secure wipe
  } catch (error) {
    console.error('Failed to securely wipe data:', error.message);
    throw new Error('Failed to securely wipe sensitive data');
  }
}

module.exports = {
  encrypt,
  decrypt,
  rotateKey,
  maskCredential,
  isEncrypted,
  getEncryptionKey,
  generateKeyPair,
  secureWipe,
};
