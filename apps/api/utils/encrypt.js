/**
 * Simple symmetric encryption for secrets at rest (Coolify tokens, API keys).
 * Uses AES-256-GCM via Node.js built-in crypto.
 *
 * Env: SECRET_KEY — 32-byte hex string (64 hex chars).
 * Generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
const crypto = require('crypto');

const KEY_HEX = process.env.SECRET_KEY;
const ALGO = 'aes-256-gcm';
const IV_LEN = 16;
const AUTH_TAG_LEN = 16;

function getKey() {
  if (!KEY_HEX) throw new Error('SECRET_KEY env var required for encryption');
  return Buffer.from(KEY_HEX, 'hex');
}

function encrypt(plaintext) {
  if (!plaintext) return null;
  const key = getKey();
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // format: iv:authTag:ciphertext (all base64)
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${enc.toString('base64')}`;
}

function decrypt(ciphertext) {
  if (!ciphertext) return null;
  const key = getKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) return ciphertext; // not encrypted (backwards compat)
  const iv = Buffer.from(parts[0], 'base64');
  const authTag = Buffer.from(parts[1], 'base64');
  const enc = Buffer.from(parts[2], 'base64');
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
