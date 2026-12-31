/**
 * GenofX Database Gateway — real SQLite per user database via Durable Objects.
 *
 * db.genofx.com (route attached by deploy-workers.yml). PRIVATE: every request
 * must carry the gateway key (x-gateway-key, a Worker secret) — the GenofX
 * backend verifies user JWTs and proxies here with x-user-id + x-db-name.
 *
 * One DO instance = one user database: id = idFromString(userId + ':' + dbName).
 * Inside it: REAL SQLite (what D1 itself is built on). Two APIs over one file:
 *   - Document API (the NoSQL collections + KV shim): the `documents` table
 *   - SQL API (D1-compatible): raw SQLite DDL/DML/SELECT on real tables
 * Every response carries x-genofx-usage: reads=<n> writes=<n> for billing.
 */

export class GenofxDatabase {
  constructor(state: any, env: any) { this.state = state; }
  state: any;
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const p = url.pathname;
    let usage = { reads: 0, writes: 0 };

    try {
      let out: any;
      if (p === '/sql' && request.method === 'POST') {
        out = await this.runSql(await request.json());
      } else if (p === '/collections' && request.method === 'GET') {
        out = await this.collections();
      } else if (p === '/list' && request.method === 'GET') {
        out = await this.list(url.searchParams.get('collection') || '', url.searchParams.get('q') || '');
      } else if (p === '/doc' && request.method === 'GET') {
        out = await this.getDoc(url.searchParams.get('collection') || '', url.searchParams.get('id') || '');
      } else if (p === '/doc' && request.method === 'PUT') {
        out = await this.putDoc(await request.json());
      } else if (p === '/doc' && request.method === 'DELETE') {
        out = await this.deleteDoc(url.searchParams.get('collection') || '', url.searchParams.get('id') || '');
      } else if (p === '/collection' && request.method === 'DELETE') {
        out = await this.deleteCollection(url.searchParams.get('collection') || '');
      } else if (p === '/db' && request.method === 'DELETE') {
        out = { deleted: await this.state.storage.deleteAll() };
      } else if (p === '/import' && request.method === 'POST') {
        out = await this.importDocs(await request.json());
      } else if (p === '/stats' && request.method === 'GET') {
        out = await this.stats();
      } else {
        return this.reply({ error: 'not_found' }, 404, usage);
      }

      // usage is tracked on the SQL object; doc ops count explicitly below
      usage.reads += (this as any).__reads || 0; usage.writes += (this as any).__writes || 0;
      return this.reply(out, 200, usage);
    } catch (e: any) {
      return this.reply({ error: e.message, code: 'db_error' }, 400, usage);
    }
  }

  private reply(body: any, status: number, usage: { reads: number; writes: number }): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'x-genofx-usage': `reads=${usage.reads} writes=${usage.writes}`,
      },
    });
  }

  /** SQL access. The DO SQLite API counts rows read/written on every cursor. */
  private async runSql({ sql, params = [] }: { sql: string; params?: any[] }): Promise<any> {
    const t0 = Date.now();
    if (!sql || typeof sql !== 'string') throw new Error('sql is required');
    if (sql.length > 100000) throw new Error('SQL too long (100KB max)');
    this.ensureSchema();

    const stmts = splitStatements(sql);
    const statements: any[] = [];
    let lastResults: any = null, changes = 0, reads = 0, writes = 0;

    const holders = stmts.map(countPlaceholders).filter(n => n > 0).length;
    if (params.length && holders > 1) {
      throw new Error('Parameters are supported for single-statement queries. Run each statement separately (this matches D1).');
    }
    let boundAlready = false;
    for (const s of stmts) {
      // positional params apply to the first statement only (same semantics as the
      // old translator); D1-style multi-statement scripts are usually unparameterized
      const cur = params.length && countPlaceholders(s) > 0 && !boundAlready
        ? (boundAlready = true, this.state.storage.sql.exec(s, ...params))
        : this.state.storage.sql.exec(s);
      const rows: any[] = [];
      for (const row of cur) rows.push(normalizeRow(row));
      const r = (cur as any).rowsRead || 0, w = (cur as any).rowsWritten || 0;
      reads += r; writes += w;
      const isSelect = /^\s*(select|with)\b/i.test(s);
      const ch = isSelect ? 0 : w; // writes are the affected rows for DML/DDL
      changes += ch;
      const stmtSummary: any = { sql: s.slice(0, 200), ok: true, changes: ch, rows_read: r, rows_written: w };
      if (isSelect) {
        const columns = (cur as any).columns || Object.keys(rows[0] || {});
        lastResults = { results: rows, rows: rows.length, columns };
        Object.assign(stmtSummary, { results: rows, rows: rows.length, columns });
      }
      statements.push(stmtSummary);
    }
    (this as any).__reads = reads; (this as any).__writes = writes;
    return {
      statements, durationMs: Date.now() - t0,
      ...(lastResults ? { results: lastResults.results, rows: lastResults.rows, columns: lastResults.columns } : { changes }),
    };
  }

  // ─── Document API (NoSQL collections over the same SQLite file) ──────────────
  private ensureSchema() {
    this.state.storage.sql.exec(`CREATE TABLE IF NOT EXISTS documents (
      collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
      created_at TEXT, updated_at TEXT,
      PRIMARY KEY (collection, id))`);
    this.state.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection)`);
  }

  private async collections() {
    this.ensureSchema();
    const rows: any[] = [];
    for (const row of this.state.storage.sql.exec(`SELECT DISTINCT collection FROM documents ORDER BY collection`)) rows.push((row as any).collection);
    const userTables: string[] = [];
    for (const row of this.state.storage.sql.exec(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'documents' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'idx_%'`)) userTables.push((row as any).name);
    (this as any).__reads = rows.length + userTables.length;
    return { collections: [...rows, ...userTables.filter(t => !rows.includes(t))] };
  }

  private async list(collection: string, q: string) {
    this.ensureSchema();
    const cur = this.state.storage.sql.exec(`SELECT data FROM documents WHERE collection = ?`, collection);
    const docs: any[] = [];
    for (const row of cur) { try { docs.push(JSON.parse((row as any).data)); } catch {} }
    (this as any).__reads = (cur as any).rowsRead || docs.length;
    let results = docs;
    if (q && q.includes(':')) {
      const [field, value] = q.split(':');
      results = docs.filter(d => String(d[field]) === value);
    }
    return { documents: results, total: results.length };
  }

  private async getDoc(collection: string, id: string) {
    this.ensureSchema();
    const cur = this.state.storage.sql.exec(`SELECT data FROM documents WHERE collection = ? AND id = ?`, collection, id);
    for (const row of cur) { (this as any).__reads = 1; return JSON.parse((row as any).data); }
    (this as any).__reads = 1;
    const err: any = new Error('Document not found'); err.status = 404; throw err;
  }

  private async putDoc({ collection, id, doc }: { collection: string; id: string; doc: any }) {
    this.ensureSchema();
    const now = new Date().toISOString();
    const cur = this.state.storage.sql.exec(`SELECT created_at FROM documents WHERE collection = ? AND id = ?`, collection, id);
    let created = null; for (const row of cur) created = (row as any).created_at;
    const full = { ...doc, _id: id, ...(created ? {} : { _createdAt: now }), _updatedAt: now };
    this.state.storage.sql.exec(`INSERT INTO documents (collection, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      collection, id, JSON.stringify(full), created || now, now);
    (this as any).__writes = 1;
    return full;
  }

  private async deleteDoc(collection: string, id: string) {
    this.ensureSchema();
    this.state.storage.sql.exec(`DELETE FROM documents WHERE collection = ? AND id = ?`, collection, id);
    (this as any).__writes = 1;
    return { deleted: true, id };
  }

  private async deleteCollection(collection: string) {
    this.ensureSchema();
    this.state.storage.sql.exec(`DELETE FROM documents WHERE collection = ?`, collection);
    (this as any).__writes = 1;
    return { deleted: true, collection };
  }

  private async importDocs({ docs }: { docs: Array<{ collection: string; id: string; doc: any }> }) {
    this.ensureSchema();
    let n = 0;
    const now = new Date().toISOString();
    for (const d of docs || []) {
      if (!d || !d.collection || !d.id || !d.doc) continue;
      const created = d.doc._createdAt || now;
      this.state.storage.sql.exec(`INSERT OR REPLACE INTO documents (collection, id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
        d.collection, d.id, JSON.stringify(d.doc), created, d.doc._updatedAt || now);
      n++;
    }
    (this as any).__writes = n;
    return { imported: n };
  }

  private async stats() {
    this.ensureSchema();
    const cur = this.state.storage.sql.exec(`SELECT COUNT(*) AS n FROM documents`);
    let count = 0; for (const row of cur) count = (row as any).n;
    // DO SQLite exposes the exact on-disk size of this database (bytes). Billed as db_storage.
    const bytes = Number((this.state.storage.sql as any).databaseSize || 0);
    return { documents: count, storage_bytes: bytes };
  }
}

/** DO SQL rows are objects keyed by column name (D1-style). Keep them, minus methods. */
function normalizeRow(row: any): any {
  const out: any = {};
  for (const k in row) if (Object.prototype.hasOwnProperty.call(row, k) && typeof row[k] !== 'function') out[k] = row[k];
  return out;
}

/** Count ? placeholders outside quotes — params bind to the first statement that has them. */
function countPlaceholders(s: string): number {
  let n = 0, q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q && s[i - 1] !== '\\') q = null; continue; }
    if (c === '\'' || c === '"') { q = c; continue; }
    if (c === '?') n++;
  }
  return n;
}

/** Split on ; outside single/double quotes and parens. */
function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '', q: string | null = null, depth = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (q) { cur += c; if (c === q && sql[i - 1] !== '\\') q = null; continue; }
    if (c === '\'' || c === '"') { q = c; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ';' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(s => s.length);
}

// ─── The gateway Worker (exported default) ────────────────────────────────────
interface Env {
  GATEWAY_KEY: string;
  DB: DurableObjectNamespace<GenofxDatabase>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
    const key = request.headers.get('x-gateway-key');
    if (!key || key !== env.GATEWAY_KEY) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
    const userId = request.headers.get('x-user-id');
    const dbName = request.headers.get('x-db-name');
    if (!userId || !dbName) {
      return new Response(JSON.stringify({ error: 'x-user-id and x-db-name required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    // one DO per user database; sanitize the name into the id (63-char SHA-based ids are fine from any string)
    const id = env.DB.idFromName(`${userId}\u0000${dbName}`);
    const stub = env.DB.get(id);
    const url = new URL(request.url);
    return stub.fetch(new Request(`https://do${url.pathname}${url.search}`, {
      method: request.method,
      headers: { 'Content-Type': 'application/json' },
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : await request.text(),
    }));
  },
};
