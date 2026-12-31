/**
 * Cloud OS File Manager Routes
 * 
 * Provides S3-backed file management endpoints for the FileManager component.
 * Bucket: genofx-userdata
 * User prefix: workspaces/{workspace_id}/files/
 */

const express = require('express');
const router = express.Router();
const workspaceOwnership = require('../middleware/workspaceOwnership');
const multer = require('multer');
const { S3Client, ListObjectsV2Command, PutObjectCommand, DeleteObjectCommand, CopyObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const BUCKET = 'genofx-userdata';
const REGION = 'us-east-1';

const s3 = new S3Client({ region: REGION });

// Multer config: store in memory for S3 upload
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 } // 100MB max
});

/**
 * Get workspace ID from auth token or x-workspace-id header
 */
function getWorkspaceId(req) {
  return req.headers['x-workspace-id'] || req.user?.workspace_id || req.user?.workspaceId;
}

// Enforce workspace ownership on all file routes
router.use(workspaceOwnership);

/**
 * Build the S3 prefix for a user's file path
 */
function buildPrefix(workspaceId, userPath) {
  const base = `workspaces/${workspaceId}/files`;
  // Normalize path - remove leading slash, ensure no double slashes
  let normalized = (userPath || '/').replace(/^\/+/, '').replace(/\/+/g, '/');
  if (normalized) {
    return `${base}/${normalized}`;
  }
  return `${base}/`;
}

/**
 * GET /api/files?path=/
 * List files and folders at the given path
 */
router.get('/', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    const userPath = req.query.path || '/';
    let prefix = buildPrefix(workspaceId, userPath);
    // Ensure prefix ends with / for folder listing
    if (!prefix.endsWith('/')) prefix += '/';

    const command = new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: prefix,
      Delimiter: '/'
    });

    const response = await s3.send(command);
    const items = [];

    // Add folders (CommonPrefixes)
    if (response.CommonPrefixes) {
      for (const cp of response.CommonPrefixes) {
        const folderPath = cp.Prefix.replace(`workspaces/${workspaceId}/files`, '');
        const name = folderPath.replace(/\/$/, '').split('/').pop();
        if (name) {
          items.push({
            name,
            path: folderPath.replace(/\/$/, ''),
            type: 'folder',
            size: 0,
            modified: null
          });
        }
      }
    }

    // Add files (Contents) - skip the prefix itself
    if (response.Contents) {
      for (const obj of response.Contents) {
        // Skip the directory marker itself
        if (obj.Key === prefix) continue;
        // Skip subfolder markers (keys ending with /)
        if (obj.Key.endsWith('/')) continue;

        const filePath = obj.Key.replace(`workspaces/${workspaceId}/files`, '');
        const name = filePath.split('/').pop();
        if (name) {
          items.push({
            name,
            path: filePath,
            type: 'file',
            size: obj.Size || 0,
            modified: obj.LastModified ? obj.LastModified.toISOString() : null
          });
        }
      }
    }

    res.json({ items });
  } catch (error) {
    console.error('[FilesRoutes] List error:', error);
    res.status(500).json({ error: 'Failed to list files' });
  }
});

/**
 * POST /api/files/upload
 * Upload a file via multipart form-data
 * Body field: file (the file), path (destination folder path)
 */
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const destPath = req.body.path || '/';
    const fileName = req.file.originalname;
    let key = buildPrefix(workspaceId, destPath);
    if (!key.endsWith('/')) key += '/';
    key += fileName;

    const command = new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: req.file.buffer,
      ContentType: req.file.mimetype
    });

    await s3.send(command);

    res.json({
      success: true,
      file: {
        name: fileName,
        path: `${destPath === '/' ? '' : destPath}/${fileName}`.replace(/\/+/g, '/'),
        type: 'file',
        size: req.file.size,
        modified: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[FilesRoutes] Upload error:', error);
    res.status(500).json({ error: 'Failed to upload file' });
  }
});

/**
 * DELETE /api/files?path=/file.txt
 * Delete a file or folder from S3
 */
router.delete('/', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    const filePath = req.query.path;
    if (!filePath) {
      return res.status(400).json({ error: 'Path query parameter is required' });
    }

    const key = buildPrefix(workspaceId, filePath);

    const command = new DeleteObjectCommand({
      Bucket: BUCKET,
      Key: key
    });

    await s3.send(command);

    res.json({ success: true, message: 'File deleted' });
  } catch (error) {
    console.error('[FilesRoutes] Delete error:', error);
    res.status(500).json({ error: 'Failed to delete file' });
  }
});

/**
 * POST /api/files/mkdir
 * Create a folder (empty object with trailing /)
 * Body: { path: "/new-folder" }
 */
router.post('/mkdir', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    const folderPath = req.body.path;
    if (!folderPath) {
      return res.status(400).json({ error: 'Path is required in request body' });
    }

    let key = buildPrefix(workspaceId, folderPath);
    if (!key.endsWith('/')) key += '/';

    const command = new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: '',
      ContentType: 'application/x-directory'
    });

    await s3.send(command);

    const name = folderPath.replace(/^\/+/, '').replace(/\/+$/, '').split('/').pop();
    res.json({
      success: true,
      folder: {
        name,
        path: folderPath,
        type: 'folder',
        size: 0,
        modified: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[FilesRoutes] Mkdir error:', error);
    res.status(500).json({ error: 'Failed to create folder' });
  }
});

/**
 * PUT /api/files/rename
 * Rename/move a file in S3 (copy + delete)
 * Body: { oldPath: "/old-name.txt", newPath: "/new-name.txt" }
 */
router.put('/rename', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    const { oldPath, newPath } = req.body;
    if (!oldPath || !newPath) {
      return res.status(400).json({ error: 'oldPath and newPath are required' });
    }

    const sourceKey = buildPrefix(workspaceId, oldPath);
    const destKey = buildPrefix(workspaceId, newPath);

    // Copy to new location
    const copyCommand = new CopyObjectCommand({
      Bucket: BUCKET,
      CopySource: `${BUCKET}/${sourceKey}`,
      Key: destKey
    });
    await s3.send(copyCommand);

    // Delete original
    const deleteCommand = new DeleteObjectCommand({
      Bucket: BUCKET,
      Key: sourceKey
    });
    await s3.send(deleteCommand);

    const name = newPath.split('/').pop();
    res.json({
      success: true,
      file: {
        name,
        path: newPath,
        type: 'file',
        size: 0,
        modified: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('[FilesRoutes] Rename error:', error);
    res.status(500).json({ error: 'Failed to rename file' });
  }
});

/**
 * GET /api/files/download?path=/file.txt
 * Generate a presigned S3 download URL (expires in 5 minutes)
 */
router.get('/download', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    if (!workspaceId) {
      return res.status(400).json({ error: 'Workspace ID required (x-workspace-id header)' });
    }

    const filePath = req.query.path;
    if (!filePath) {
      return res.status(400).json({ error: 'Path query parameter is required' });
    }

    const key = buildPrefix(workspaceId, filePath);

    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: key
    });

    const url = await getSignedUrl(s3, command, { expiresIn: 300 }); // 5 minutes

    res.json({ success: true, url, expiresIn: 300 });
  } catch (error) {
    console.error('[FilesRoutes] Download URL error:', error);
    res.status(500).json({ error: 'Failed to generate download URL' });
  }
});

module.exports = router;
