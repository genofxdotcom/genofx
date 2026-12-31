/**
 * Storage Configuration — S3-compatible client for Cloudflare R2
 * 
 * Uses R2 when R2_ENDPOINT is set, falls back to AWS S3.
 * All existing code that uses S3Client should import from here instead.
 * 
 * R2 is S3-compatible — same API, same SDK, different endpoint.
 */
const { S3Client } = require('@aws-sdk/client-s3');

// Normalize R2 endpoint — ensure it starts with https:// and has no trailing slash
const r2Endpoint = process.env.R2_ENDPOINT
  ? process.env.R2_ENDPOINT.replace(/\/$/, '').startsWith('http')
    ? process.env.R2_ENDPOINT.replace(/\/$/, '')
    : `https://${process.env.R2_ENDPOINT.replace(/\/$/, '')}`
  : null;

const storageClient = new S3Client(r2Endpoint ? {
  region: 'auto',
  endpoint: r2Endpoint,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY,
  },
  forcePathStyle: false, // R2 uses virtual-hosted-style URLs
} : {
  region: process.env.AWS_REGION || 'ap-south-1',
});

const useR2 = !!r2Endpoint;

// Bucket names — consolidated into one R2 bucket with prefixes
const BUCKETS = {
  // Main storage bucket (replaces genofx-userdata, genofx-avatars-production, genofx-database-storage)
  storage: process.env.R2_BUCKET || process.env.S3_USERDATA_BUCKET || 'genofx-storage',
  // Sitemaps bucket
  sitemaps: process.env.R2_SITEMAPS_BUCKET || 'genofx-sitemaps',
};

// Prefixes within the storage bucket
const PREFIXES = {
  userFiles: (userId) => `userdata/workspaces/${userId}/files/`,
  appData: (userId, slug) => `userdata/users/${userId}/apps/${slug}/`,
  avatars: 'avatars/',
  frames: 'database/frames/',
  whiteboards: 'database/workspaces/',
};

module.exports = {
  storageClient,
  BUCKETS,
  PREFIXES,
  useR2,
};
