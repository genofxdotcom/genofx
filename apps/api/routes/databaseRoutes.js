const { sendError } = require('../utils/sendError');
/**
 * GenofX Database — R2-backed NoSQL document store
 * 
 * Structure in R2: db/{userId}/{dbName}/{collection}/{docId}.json
 * Index: db/{userId}/{dbName}/{collection}/_index.json
 *
 * Routes:
 *   POST   /api/db/:dbName/:collection              — Create document
 *   GET    /api/db/:dbName/:collection              — List documents (with optional ?q=field:value filter)
 *   GET    /api/db/:dbName/:collection/:id          — Get document
 *   PUT    /api/db/:dbName/:collection/:id          — Update document
 *   DELETE /api/db/:dbName/:collection/:id          — Delete document
 *   GET    /api/db                                   — List databases
 *   GET    /api/db/:dbName                           — List collections
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { INFRA } = require('../config/plans');
const meter = require('../services/meterService');
const { log } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

const s3 = new S3Client({
  region: 'auto',
  endpoint: INFRA.r2_endpoint,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
  forcePathStyle: true,
});
const BUCKET = INFRA.r2_bucket || 'genofx-storage';
// Durable-Objects SQLite backend (real SQLite per user database — the engine D1 is built
// on). DB_BACKEND=do flips every handler below onto services/doDatabase.js; 'r2' keeps the
// legacy JSON-document store. Both paths answer the exact same API.
const USE_DO = process.env.DB_BACKEND === 'do';
const doDb = require('../services/doDatabase');

function dbPrefix(userId, dbName, collection) {
  return `users/${userId}/databases/${dbName}/${collection}/`;
}

// ─── List databases ──────────────────────────────────────────────
// NOTE: documents are written under users/{userId}/databases/{db}/{collection}/
// (see dbPrefix). The list MUST scan that same prefix or nothing shows up.
router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    if (USE_DO) return res.json({ databases: await doDb.listDatabases(userId) });
    const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `users/${userId}/databases/`, Delimiter: '/' }));
    const dbs = (r.CommonPrefixes || []).map(p => p.Prefix.split('/')[3]).filter(Boolean);
    res.json({ databases: dbs });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── List collections in a database ──────────────────────────────
router.get('/:dbName', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    if (USE_DO) return res.json({ collections: await doDb.listCollections(userId, req.params.dbName) });
    const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `users/${userId}/databases/${req.params.dbName}/`, Delimiter: '/' }));
    const collections = (r.CommonPrefixes || []).map(p => p.Prefix.split('/')[4]).filter(Boolean);
    res.json({ collections });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── POST /:dbName/sql — run SQL (SQLite dialect) against the NoSQL store ────
// The sqlTranslator maps D1-style SQL onto documents: CREATE TABLE → collection +
// _schema.json, INSERT → docs, SELECT → scan/filter/project. This is how D1-based
// worker code and migration files run unchanged on GenofX.
router.post('/:dbName/sql', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { sql, params } = req.body || {};
  if (!sql || typeof sql !== 'string') return res.status(400).json({ error: 'sql is required' });
  if (sql.length > 100000) return res.status(400).json({ error: 'SQL too long (100KB max)' });

  if (USE_DO) {
    // REAL SQLite (D1 semantics): raw SQL executes on the user's DO database.
    try {
      const result = await doDb.runSql(userId, req.params.dbName, sql, params || []);
      await meter.record(userId, 'db', 'compute', (result.statements || []).length);
      return res.json(result);
    } catch (e) {
      return res.status(e.status === 404 ? 404 : 400).json({ error: e.message, code: e.status === 404 ? 'not_found' : 'db_error' });
    }
  }

  const r2Adapter = {
    listCollections: async (db) => {
      const r = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `users/${userId}/databases/${db}/`, Delimiter: '/' }));
      return (r.CommonPrefixes || []).map(p => p.Prefix.split('/')[4]).filter(Boolean);
    },
    getSchema: async (db, table) => {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `users/${userId}/databases/${db}/${table}/_schema.json` }));
        return JSON.parse(await r.Body.transformToString());
      } catch { return null; }
    },
    putSchema: async (db, table, schema) => {
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: `users/${userId}/databases/${db}/${table}/_schema.json`, Body: JSON.stringify(schema), ContentType: 'application/json' }));
    },
    deleteSchema: async (db, table) => {
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: `users/${userId}/databases/${db}/${table}/_schema.json` }));
    },
    listDocs: async (db, table) => {
      const prefix = `users/${userId}/databases/${db}/${table}/`;
      const out = [];
      let token;
      do {
        const list = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: token }));
        for (const obj of list.Contents || []) {
          const name = obj.Key.slice(prefix.length);
          if (!name.endsWith('.json') || name.startsWith('_')) continue;
          try {
            const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: obj.Key }));
            out.push(JSON.parse(await r.Body.transformToString()));
          } catch { /* skip unreadable */ }
        }
        token = list.IsTruncated ? list.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
    getDoc: async (db, table, id) => {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `users/${userId}/databases/${db}/${table}/${id}.json` }));
        return JSON.parse(await r.Body.transformToString());
      } catch { return null; }
    },
    putDoc: async (db, table, doc) => {
      const prefix = `users/${userId}/databases/${db}/${table}/`;
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: `${prefix}${doc._id}.json`, Body: JSON.stringify(doc), ContentType: 'application/json' }));
      // keep the listing index fresh too (dashboard + GET /:collection read it)
      try { await updateIndex(userId, db, table, doc._id, doc, 'upsert'); } catch {}
    },
    deleteDoc: async (db, table, id) => {
      await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: `users/${userId}/databases/${db}/${table}/${id}.json` }));
      try { await updateIndex(userId, db, table, id, null, 'delete'); } catch {}
    },
  };

  try {
    const result = await require('../services/sqlTranslator').run(sql, r2Adapter, req.params.dbName, { params: params || [] });
    await meter.record(userId, 'db', 'compute', (result.statements || []).length);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message, code: e.name === 'SqlError' ? 'sql_error' : 'db_error' });
  }
});

// ─── List documents (with optional filter) ───────────────────────
router.get('/:dbName/:collection', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const prefix = dbPrefix(userId, req.params.dbName, req.params.collection);
  const query = req.query.q; // Format: field:value

  if (USE_DO) {
    try { return res.json(await doDb.listDocuments(userId, req.params.dbName, req.params.collection, query)); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }

  try {
    // Read index file
    const indexKey = `${prefix}_index.json`;
    let index = [];
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: indexKey }));
      const body = await r.Body.transformToString();
      index = JSON.parse(body);
    } catch {}

    // Apply filter if provided
    let results = index;
    if (query) {
      const [field, value] = query.split(':');
      if (field && value) {
        results = index.filter(doc => String(doc[field]) === value);
      }
    }

    await meter.record(userId, 'db', 'compute', 1);
    res.json({ documents: results, total: results.length });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── Get document ────────────────────────────────────────────────
router.get('/:dbName/:collection/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  if (USE_DO) {
    try { const doc = await doDb.getDocument(userId, req.params.dbName, req.params.collection, req.params.id); return res.json(doc); }
    catch (e) { if (e.status === 404) return res.status(404).json({ error: 'Document not found' }); return sendError(res, e, 'databaseRoutes'); }
  }
  const key = `${dbPrefix(userId, req.params.dbName, req.params.collection)}${req.params.id}.json`;

  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    const body = await r.Body.transformToString();
    await meter.record(userId, 'db', 'compute', 1);
    res.json(JSON.parse(body));
  } catch (e) {
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return res.status(404).json({ error: 'Document not found' });
    sendError(res, e, 'databaseRoutes');
  }
});

// ─── Create document ─────────────────────────────────────────────
router.post('/:dbName/:collection', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection } = req.params;
  const data = req.body;
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Request body must be a JSON object' });

  const docId = data._id || uuidv4();
  if (USE_DO) {
    try { const doc = await doDb.putDocument(userId, dbName, collection, docId, data); return res.status(201).json(doc); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }
  const doc = { ...data, _id: docId, _createdAt: new Date().toISOString(), _updatedAt: new Date().toISOString() };
  const prefix = dbPrefix(userId, dbName, collection);
  const key = `${prefix}${docId}.json`;

  try {
    // Store document
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: JSON.stringify(doc), ContentType: 'application/json' }));

    // Update index
    await updateIndex(userId, dbName, collection, docId, doc, 'upsert');

    // Track storage
    const size = Buffer.byteLength(JSON.stringify(doc)) / (1024 * 1024 * 1024);
    await meter.record(userId, 'db', 'storage', size);
    await meter.record(userId, 'db', 'compute', 1);

    res.status(201).json(doc);
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── Update document ─────────────────────────────────────────────
router.put('/:dbName/:collection/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection, id } = req.params;
  const data = req.body;
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Request body must be a JSON object' });

  if (USE_DO) {
    try { const doc = await doDb.putDocument(userId, dbName, collection, id, data); return res.json(doc); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }
  const doc = { ...data, _id: id, _updatedAt: new Date().toISOString() };
  const key = `${dbPrefix(userId, dbName, collection)}${id}.json`;

  try {
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: JSON.stringify(doc), ContentType: 'application/json' }));
    await updateIndex(userId, dbName, collection, id, doc, 'upsert');
    await meter.record(userId, 'db', 'compute', 1);
    res.json(doc);
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── Delete document ─────────────────────────────────────────────
router.delete('/:dbName/:collection/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection, id } = req.params;
  if (USE_DO) {
    try { const out = await doDb.deleteDocument(userId, dbName, collection, id); return res.json(out); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }
  const key = `${dbPrefix(userId, dbName, collection)}${id}.json`;

  try {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
    await updateIndex(userId, dbName, collection, id, null, 'delete');
    await meter.record(userId, 'db', 'compute', 1);
    res.json({ deleted: true, id });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// Recursively delete every object under a prefix (paginated). Returns count deleted.
async function deletePrefix(prefix) {
  let deleted = 0;
  let ContinuationToken;
  do {
    const list = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken }));
    const keys = (list.Contents || []).map(o => ({ Key: o.Key }));
    if (keys.length) {
      // DeleteObjects handles up to 1000 keys per call.
      for (let i = 0; i < keys.length; i += 1000) {
        const batch = keys.slice(i, i + 1000);
        await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: batch, Quiet: true } }));
        deleted += batch.length;
      }
    }
    ContinuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return deleted;
}

// ─── Delete a whole COLLECTION/TABLE (all its documents + index) ─────────────
router.delete('/:dbName/:collection', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection } = req.params;
  if (USE_DO) {
    try { const out = await doDb.deleteCollection(userId, dbName, collection); return res.json({ deleted: true, dbName, collection, objects_deleted: out || 0 }); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }
  try {
    const deleted = await deletePrefix(dbPrefix(userId, dbName, collection));
    await meter.record(userId, 'db', 'compute', 1);
    log.info('[db] collection deleted', { userId, dbName, collection, deleted });
    res.json({ deleted: true, dbName, collection, objects_deleted: deleted });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── Delete a whole DATABASE (all collections + documents) ───────────────────
router.delete('/:dbName', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName } = req.params;
  if (USE_DO) {
    try { const out = await doDb.deleteDatabase(userId, dbName); return res.json({ deleted: true, dbName, objects_deleted: out || 0 }); }
    catch (e) { return sendError(res, e, 'databaseRoutes'); }
  }
  try {
    const deleted = await deletePrefix(`users/${userId}/databases/${dbName}/`);
    await meter.record(userId, 'db', 'compute', 1);
    log.info('[db] database deleted', { userId, dbName, deleted });
    res.json({ deleted: true, dbName, objects_deleted: deleted });
  } catch (e) { sendError(res, e, 'databaseRoutes'); }
});

// ─── Index management ────────────────────────────────────────────
async function updateIndex(userId, dbName, collection, docId, doc, action) {
  const indexKey = `${dbPrefix(userId, dbName, collection)}_index.json`;
  let index = [];

  // Read existing index
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: indexKey }));
    const body = await r.Body.transformToString();
    index = JSON.parse(body);
  } catch {}

  if (action === 'upsert') {
    // Remove old entry if exists, add new
    index = index.filter(d => d._id !== docId);
    // Store only indexable fields (first-level primitives, max 10 fields)
    const indexEntry = { _id: docId, _updatedAt: doc._updatedAt };
    const keys = Object.keys(doc).filter(k => !k.startsWith('_') && typeof doc[k] !== 'object').slice(0, 10);
    keys.forEach(k => { indexEntry[k] = doc[k]; });
    index.push(indexEntry);
  } else if (action === 'delete') {
    index = index.filter(d => d._id !== docId);
  }

  // Write updated index
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: indexKey, Body: JSON.stringify(index), ContentType: 'application/json' }));
}

// Shared document-create used by the HTTP route AND the AI agent (single write path).
async function createDocument(userId, dbName, collection, data = {}) {
  const docId = data._id || uuidv4();
  if (USE_DO) return doDb.putDocument(userId, dbName, collection, docId, data);
  const doc = { ...data, _id: docId, _createdAt: new Date().toISOString(), _updatedAt: new Date().toISOString() };
  const key = `${dbPrefix(userId, dbName, collection)}${docId}.json`;
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: JSON.stringify(doc), ContentType: 'application/json' }));
  await updateIndex(userId, dbName, collection, docId, doc, 'upsert');
  return doc;
}

// ─── Bulk Import (JSON array or CSV) ─────────────────────────────────────────
router.post('/:dbName/:collection/import', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection } = req.params;
  const { documents, csv, format } = req.body;

  try {
    let docs = [];

    if (format === 'csv' || csv) {
      // Parse CSV: first line is headers, subsequent lines are values
      const lines = (csv || '').trim().split('\n');
      if (lines.length < 2) return res.status(400).json({ error: 'CSV must have at least a header row and one data row' });
      const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
      for (let i = 1; i < lines.length; i++) {
        const values = parseCsvLine(lines[i]);
        if (values.length !== headers.length) continue; // skip malformed rows
        const doc = {};
        headers.forEach((h, idx) => { doc[h] = autoType(values[idx]); });
        docs.push(doc);
      }
    } else if (Array.isArray(documents)) {
      docs = documents;
    } else {
      return res.status(400).json({ error: 'Provide { documents: [...] } or { csv: "...", format: "csv" }' });
    }

    if (docs.length === 0) return res.status(400).json({ error: 'No documents to import' });
    if (docs.length > 1000) return res.status(400).json({ error: 'Max 1000 documents per import' });

    if (USE_DO) {
      const rows = docs.map(raw => {
        const docId = raw._id || uuidv4();
        return { collection, id: docId, doc: { ...raw, _id: docId, _createdAt: new Date().toISOString(), _updatedAt: new Date().toISOString() } };
      });
      const out = await doDb.importDocs(userId, dbName, rows);
      return res.json({ imported: out.imported, total_bytes: JSON.stringify(docs).length });
    }

    const prefix = dbPrefix(userId, dbName, collection);
    let imported = 0;
    let totalBytes = 0;

    // Read existing index
    const indexKey = `${prefix}_index.json`;
    let index = [];
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: indexKey }));
      const body = await r.Body.transformToString();
      index = JSON.parse(body);
    } catch {}

    for (const rawDoc of docs) {
      const docId = rawDoc._id || uuidv4();
      const doc = { ...rawDoc, _id: docId, _createdAt: new Date().toISOString(), _updatedAt: new Date().toISOString() };
      const key = `${prefix}${docId}.json`;
      const body = JSON.stringify(doc);

      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: 'application/json' }));
      totalBytes += Buffer.byteLength(body);

      // Update index inline
      index = index.filter(d => d._id !== docId);
      const indexEntry = { _id: docId, _updatedAt: doc._updatedAt };
      const keys = Object.keys(doc).filter(k => !k.startsWith('_') && typeof doc[k] !== 'object').slice(0, 10);
      keys.forEach(k => { indexEntry[k] = doc[k]; });
      index.push(indexEntry);

      imported++;
    }

    // Write updated index
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: indexKey, Body: JSON.stringify(index), ContentType: 'application/json' }));

    // Track storage
    await meter.record(userId, 'db', 'storage', totalBytes / (1024 * 1024 * 1024));
    await meter.record(userId, 'db', 'compute', imported);

    res.json({ imported, total_bytes: totalBytes });
  } catch (e) {
    sendError(res, e, 'databaseRoutes');
  }
});

// ─── Export Collection (JSON or CSV) ─────────────────────────────────────────
router.get('/:dbName/:collection/export', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { dbName, collection } = req.params;
  const format = req.query.format || 'json'; // json | csv

  let documents = [];
  if (USE_DO) {
    documents = (await doDb.listDocuments(userId, dbName, collection)).documents || [];
  } else {
    const prefix = dbPrefix(userId, dbName, collection);
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: `${prefix}_index.json` }));
      const body = await r.Body.transformToString();
      documents = JSON.parse(body);
    } catch {}
    // For full export, fetch each document (up to 500)
    if (documents.length <= 500) {
      const fullDocs = [];
      for (const doc of documents) {
        try {
          const key = `${prefix}${doc._id}.json`;
          const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
          const body = await r.Body.transformToString();
          fullDocs.push(JSON.parse(body));
        } catch {}
      }
      documents = fullDocs;
    }
  }

  try {
    await meter.record(userId, 'db', 'compute', documents.length);

    if (format === 'csv') {
      if (documents.length === 0) {
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${collection}.csv"`);
        return res.send('');
      }
      // Extract all unique keys
      const allKeys = new Set();
      documents.forEach(doc => Object.keys(doc).forEach(k => allKeys.add(k)));
      const headers = [...allKeys];

      const csvLines = [headers.map(h => `"${h}"`).join(',')];
      for (const doc of documents) {
        const row = headers.map(h => {
          const val = doc[h];
          if (val === null || val === undefined) return '';
          if (typeof val === 'object') return `"${JSON.stringify(val).replace(/"/g, '""')}"`;
          return `"${String(val).replace(/"/g, '""')}"`;
        });
        csvLines.push(row.join(','));
      }

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${collection}.csv"`);
      return res.send(csvLines.join('\n'));
    }

    // JSON format
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${collection}.json"`);
    res.json({ documents, total: documents.length });
  } catch (e) {
    sendError(res, e, 'databaseRoutes');
  }
});

// ─── CSV Parsing Helper ──────────────────────────────────────────────────────
function parseCsvLine(line) {
  const values = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
}

function autoType(val) {
  if (val === '' || val === null || val === undefined) return null;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null') return null;
  const num = Number(val);
  if (!isNaN(num) && val.trim() !== '') return num;
  return val.replace(/^"|"$/g, '');
}

module.exports = router;
module.exports.createDocument = createDocument;
/** Delete one collection and all its documents (used by project teardown). */
module.exports.deleteCollection = (userId, dbName, collection) => deletePrefix(dbPrefix(userId, dbName, collection));
