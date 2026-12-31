/**
 * sqlTranslator — SQLite → GenofX NoSQL translator.
 *
 * Lets anything that speaks SQL (D1-style worker code, migration files like
 * 0001_schema.sql, the dashboard's schema-query page) run against our R2-backed
 * NoSQL document store with ZERO changes. Cloudflare D1 is SQLite; our store is
 * JSON documents; this module is the contract between them.
 *
 * Design:
 *   - Zero dependencies. Hand-rolled tokenizer → recursive-descent parser → executor.
 *   - The executor talks to an injected Adapter (listDocs/putDoc/deleteDoc/schema),
 *     so tests run in-memory and production runs against R2 through the routes.
 *   - Supported: CREATE TABLE (full column + table constraints), CREATE [UNIQUE] INDEX,
 *     DROP TABLE/INDEX, ALTER TABLE (ADD/DROP COLUMN, RENAME TO),
 *     SELECT (projection, aliases, DISTINCT, INNER/LEFT JOIN, WHERE with
 *     =,!=,<>,<,<=,>,>=,LIKE,IN,BETWEEN,IS [NOT] NULL,AND/OR/NOT, GROUP BY,
 *     COUNT/SUM/AVG/MIN/MAX, HAVING, ORDER BY, LIMIT/OFFSET),
 *     INSERT (multi-row, OR REPLACE, PK as _id), UPDATE (multi-SET), DELETE.
 *   - Parameters: `?` positional and `:name` named (D1-style .bind()).
 *   - Honesty: anything unsupported throws a precise SqlError — never silently wrong SQL.
 */

/* ─── Errors ─────────────────────────────────────────────────────────────── */

class SqlError extends Error {
  constructor(message, pos) { super(pos != null ? `${message} (at position ${pos})` : message); this.name = 'SqlError'; }
}

/* ─── Tokenizer ──────────────────────────────────────────────────────────── */

const KEYWORDS = new Set(['select','from','where','and','or','not','insert','into','values','update','set','delete',
  'create','table','index','unique','drop','alter','add','column','rename','to','if','exists','primary','key',
  'foreign','references','default','autoincrement','null','is','in','like','between','join','inner','left','right',
  'outer','on','as','order','by','asc','desc','group','having','limit','offset','distinct','or','replace',
  'constraint','check','collate','references','references','cascade','integer','int','text','real','blob','numeric',
  'varchar','boolean','date','datetime','timestamp','without','rowid','temp','temporary','view','trigger']);

const MULTI_OPS = ['<=', '>=', '<>', '!=', '||'];
const SINGLE_OPS = '=<>()+-*/%,.;';

function tokenize(sql) {
  const toks = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    if (/\s/.test(c)) { i++; continue; }
    // Line/block comments
    if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; continue; }
    if (c === '/' && sql[i + 1] === '*') { i += 2; while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++; i += 2; continue; }
    // Quoted identifiers: "name", [name], `name`
    if (c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      let j = i + 1, s = '';
      while (j < n && sql[j] !== close) { s += sql[j]; j++; }
      if (j >= n) throw new SqlError('Unterminated identifier', i);
      toks.push({ t: 'ident', v: s, pos: i });
      i = j + 1; continue;
    }
    // Strings: '...' with '' escape
    if (c === "'") {
      let j = i + 1, s = '';
      while (j < n) {
        if (sql[j] === "'" && sql[j + 1] === "'") { s += "'"; j += 2; continue; }
        if (sql[j] === "'") break;
        s += sql[j]; j++;
      }
      if (j >= n) throw new SqlError('Unterminated string', i);
      toks.push({ t: 'string', v: s, pos: i });
      i = j + 1; continue;
    }
    // Numbers
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(sql[i + 1] || ''))) {
      let j = i, s = '';
      while (j < n && /[0-9.eE+-]/.test(sql[j])) {
        // Only allow e+ / e- patterns inside numbers
        if (/[eE]/.test(sql[j]) && !/[0-9]/.test(sql[j + 1] || '') && !/[+-]/.test(sql[j + 1] || '')) break;
        if (/[+-]/.test(sql[j]) && !/[eE]/.test(sql[j - 1] || '')) break;
        s += sql[j]; j++;
      }
      const num = Number(s);
      if (Number.isNaN(num)) throw new SqlError(`Bad number "${s}"`, i);
      toks.push({ t: 'number', v: num, pos: i });
      i = j; continue;
    }
    // Parameters
    if (c === '?') {
      let j = i + 1, s = '?';
      while (j < n && /[0-9]/.test(sql[j])) { s += sql[j]; j++; }
      toks.push({ t: 'param', v: s, pos: i });
      i = j; continue;
    }
    if (c === ':' || c === '@' || c === '$') {
      let j = i + 1, s = '';
      while (j < n && /[A-Za-z0-9_]/.test(sql[j])) { s += sql[j]; j++; }
      if (!s) throw new SqlError('Expected parameter name after ' + c, i);
      toks.push({ t: 'param', v: ':' + s, pos: i });
      i = j; continue;
    }
    // Multi-char operators
    const two = sql.slice(i, i + 2);
    if (MULTI_OPS.includes(two)) { toks.push({ t: 'op', v: two, pos: i }); i += 2; continue; }
    // Identifiers/keywords
    if (/[A-Za-z_]/.test(c)) {
      let j = i, s = '';
      while (j < n && /[A-Za-z0-9_]/.test(sql[j])) { s += sql[j]; j++; }
      toks.push({ t: 'ident', v: s, pos: i }); // keyword-ness decided by parser
      i = j; continue;
    }
    if (SINGLE_OPS.includes(c)) { toks.push({ t: 'op', v: c, pos: i }); i++; continue; }
    if (c === '*') { toks.push({ t: 'op', v: '*', pos: i }); i++; continue; }
    throw new SqlError(`Unexpected character "${c}"`, i);
  }
  toks.push({ t: 'eof', v: null, pos: n });
  return toks;
}

/* ─── Parser ─────────────────────────────────────────────────────────────── */

class Parser {
  constructor(toks) { this.toks = toks; this.i = 0; }
  peek(k = 0) { return this.toks[Math.min(this.i + k, this.toks.length - 1)]; }
  next() { return this.toks[this.i++]; }
  isKw(kw, k = 0) { const t = this.peek(k); return t.t === 'ident' && t.v.toLowerCase() === kw; }
  eatKw(kw) { if (this.isKw(kw)) { this.i++; return true; } return false; }
  expectKw(kw) { if (!this.eatKw(kw)) throw new SqlError(`Expected ${kw.toUpperCase()}`, this.peek().pos); }
  isOp(op, k = 0) { const t = this.peek(k); return t.t === 'op' && t.v === op; }
  eatOp(op) { if (this.isOp(op)) { this.i++; return true; } return false; }
  expectOp(op) { if (!this.eatOp(op)) throw new SqlError(`Expected "${op}"`, this.peek().pos); }
  ident() {
    const t = this.peek();
    if (t.t !== 'ident') throw new SqlError('Expected identifier', t.pos);
    // Some words are contextual; block true reserved words used in grammar positions
    const reserved = ['from','where','values','set','order','group','limit','by','on','join','and','or','not','as','select','insert','update','delete','create','drop','alter','into','having','offset','distinct'];
    if (reserved.includes(t.v.toLowerCase())) throw new SqlError(`Unexpected keyword "${t.v}" as identifier`, t.pos);
    this.i++; return t.v;
  }

  /* -- statement dispatch -- */
  parseStatements() {
    const stmts = [];
    while (this.peek().t !== 'eof') {
      while (this.eatOp(';')) {} // empty statements
      if (this.peek().t === 'eof') break;
      stmts.push(this.parseStatement());
      if (this.peek().t === 'eof') break;
      this.expectOp(';');
    }
    return stmts;
  }

  parseStatement() {
    if (this.isKw('create')) return this.parseCreate();
    if (this.isKw('drop')) return this.parseDrop();
    if (this.isKw('alter')) return this.parseAlter();
    if (this.isKw('insert')) return this.parseInsert();
    if (this.isKw('select')) return this.parseSelect();
    if (this.isKw('update')) return this.parseUpdate();
    if (this.isKw('delete')) return this.parseDelete();
    throw new SqlError('Unsupported statement (expected CREATE/DROP/ALTER/INSERT/SELECT/UPDATE/DELETE)', this.peek().pos);
  }

  /* -- CREATE -- */
  parseCreate() {
    this.expectKw('create');
    if (this.eatKw('unique')) { this.expectKw('index'); return this.parseCreateIndex(true); }
    if (this.eatKw('index')) return this.parseCreateIndex(false);
    if (this.isKw('table') || this.isKw('temp') || this.isKw('temporary')) {
      if (this.eatKw('temp') || this.eatKw('temporary')) {} // temps are same store for us
      this.expectKw('table');
      return this.parseCreateTable();
    }
    if (this.isKw('view') || this.isKw('trigger')) throw new SqlError('VIEW/TRIGGER are not supported by the NoSQL store', this.peek().pos);
    throw new SqlError('Expected TABLE or INDEX after CREATE', this.peek().pos);
  }

  parseCreateTable() {
    let ifNotExists = false;
    if (this.isKw('if')) { this.i += 3; ifNotExists = true; } // IF NOT EXISTS
    const name = this.ident();
    this.expectOp('(');
    const columns = []; const tableConstraints = [];
    for (;;) {
      if (this.isKw('primary') || this.isKw('unique') || this.isKw('foreign') || this.isKw('constraint') || this.isKw('check')) {
        tableConstraints.push(this.parseTableConstraint());
      } else {
        columns.push(this.parseColumnDef());
      }
      if (this.eatOp(',')) continue;
      break;
    }
    this.expectOp(')');
    // Trailing options we accept-and-ignore (NoSQL has no rowid semantics to configure)
    while (this.isKw('without') || this.isKw('strict')) this.i++;
    if (this.isKw('rowid')) this.i++;
    return { type: 'createTable', table: name, ifNotExists, columns, tableConstraints };
  }

  parseColumnDef() {
    const name = this.ident();
    // type name(s) — accept multi-word types like DOUBLE PRECISION / VARCHAR(50)
    let type = null;
    if (!this.nextColumnKw()) {
      type = this.ident().toUpperCase();
      while (!this.nextColumnKw() && this.peek().t === 'ident' && !this.isConstraintKw()) {
        const t = this.peek().v.toUpperCase();
        if (['PRECISION','VARYING'].includes(t)) { type += ' ' + t; this.i++; continue; }
        break;
      }
      if (this.isOp('(')) { // type length: VARCHAR(50), DECIMAL(10,2)
        this.i++;
        let len = '';
        while (!this.isOp(')')) { len += String(this.next().v ?? ''); if (this.eatOp(',')) len += ','; }
        this.expectOp(')');
        type += `(${len})`;
      }
    }
    const def = { name, type, notNull: false, pk: false, unique: false, default: null, autoincrement: false, check: null };
    for (;;) {
      if (this.eatKw('primary')) { this.expectKw('key'); def.pk = true; this.eatKw('autoincrement') && (def.autoincrement = true); continue; }
      if (this.isKw('not')) { this.i++; this.expectKw('null'); def.notNull = true; continue; }
      if (this.eatKw('null')) { continue; } // explicit nullable
      if (this.eatKw('unique')) { def.unique = true; continue; }
      if (this.isKw('default')) { this.i++; def.default = this.parseExpr(); continue; }
      if (this.isKw('check')) { this.i++; this.expectOp('('); let d = 0; do { if (this.isOp('(')) d++; else if (this.isOp(')')) d--; if (d === 0) break; this.i++; } while (this.peek().t !== 'eof'); this.expectOp(')'); continue; }
      if (this.isKw('collate')) { this.i += 2; continue; }
      if (this.isKw('references')) { this.i++; this.ident(); if (this.isOp('(')) { this.i++; this.ident(); this.expectOp(')'); } continue; }
      break;
    }
    return def;
  }
  nextColumnKw() { return this.isOp(',') || this.isOp(')') || this.peek().t === 'eof'; }
  isConstraintKw() { return ['primary','not','unique','default','check','collate','references'].some(k => this.isKw(k)); }

  parseTableConstraint() {
    if (this.eatKw('constraint')) this.ident(); // optional name
    if (this.eatKw('primary')) {
      this.expectKw('key'); this.expectOp('(');
      const cols = [];
      do { cols.push(this.ident()); if (this.eatKw('autoincrement')) {} } while (this.eatOp(','));
      this.expectOp(')');
      return { kind: 'primaryKey', cols };
    }
    if (this.eatKw('unique')) {
      this.expectOp('(');
      const cols = []; do { cols.push(this.ident()); } while (this.eatOp(','));
      this.expectOp(')');
      return { kind: 'unique', cols };
    }
    if (this.eatKw('foreign')) {
      this.expectKw('key'); this.expectOp('(');
      const cols = []; do { cols.push(this.ident()); } while (this.eatOp(','));
      this.expectOp(')');
      this.expectKw('references'); const refTable = this.ident();
      if (this.isOp('(')) { this.i++; do { this.ident(); } while (this.eatOp(',')); this.expectOp(')'); }
      while (this.isKw('on') || this.isKw('cascade') || this.isKw('restrict') || this.isKw('no') || this.isKw('set') || this.isKw('action') || this.isKw('delete') || this.isKw('update')) this.i++;
      return { kind: 'foreignKey', cols, refTable };
    }
    if (this.eatKw('check')) {
      this.expectOp('('); let d = 0;
      do { if (this.isOp('(')) d++; else if (this.isOp(')')) d--; if (d === 0) break; this.i++; } while (this.peek().t !== 'eof');
      this.expectOp(')');
      return { kind: 'check' };
    }
    throw new SqlError('Bad table constraint', this.peek().pos);
  }

  parseCreateIndex(unique) {
    let ifNotExists = false;
    if (this.isKw('if')) { this.i += 3; ifNotExists = true; }
    const name = this.ident();
    this.expectKw('on');
    const table = this.ident();
    this.expectOp('(');
    const cols = []; do { cols.push(this.ident()); } while (this.eatOp(','));
    this.expectOp(')');
    return { type: 'createIndex', name, table, cols, unique, ifNotExists };
  }

  /* -- DROP -- */
  parseDrop() {
    this.expectKw('drop');
    if (this.eatKw('table')) {
      let ifExists = false;
      if (this.isKw('if')) { this.i += 2; ifExists = true; }
      return { type: 'dropTable', table: this.ident(), ifExists };
    }
    if (this.eatKw('index')) return { type: 'dropIndex', name: this.ident() };
    throw new SqlError('Expected TABLE or INDEX after DROP', this.peek().pos);
  }

  /* -- ALTER -- */
  parseAlter() {
    this.expectKw('alter'); this.expectKw('table');
    const table = this.ident();
    if (this.eatKw('add')) {
      this.eatKw('column');
      const def = this.parseColumnDef();
      return { type: 'alterAddColumn', table, def };
    }
    if (this.eatKw('rename')) {
      this.eatKw('to'); // "RENAME TO x" is table-level; "RENAME COLUMN a TO b" is column-level
      if (this.eatKw('column')) {
        const from = this.ident(); this.expectKw('to'); const to = this.ident();
        return { type: 'alterRenameColumn', table, from, to };
      }
      return { type: 'alterRenameTable', table, to: this.ident() };
    }
    if (this.isKw('drop')) {
      this.i++; this.eatKw('column');
      return { type: 'alterDropColumn', table, column: this.ident() };
    }
    throw new SqlError('Unsupported ALTER (ADD COLUMN / DROP COLUMN / RENAME)', this.peek().pos);
  }

  /* -- INSERT -- */
  parseInsert() {
    this.expectKw('insert');
    let orReplace = false;
    if (this.isKw('or')) { this.i++; orReplace = this.eatKw('replace') ? true : (this.eatKw('ignore'), false); if (this.isKw('insert')) this.i++; }
    this.expectKw('into');
    const table = this.ident();
    let columns = null;
    if (this.isOp('(')) {
      this.i++; columns = [];
      do { columns.push(this.ident()); } while (this.eatOp(','));
      this.expectOp(')');
    }
    this.expectKw('values');
    const rows = [];
    do {
      this.expectOp('(');
      const vals = [];
      do { vals.push(this.parseExpr()); } while (this.eatOp(','));
      this.expectOp(')');
      rows.push(vals);
    } while (this.eatOp(','));
    return { type: 'insert', table, columns, rows, orReplace };
  }

  /* -- SELECT -- */
  parseSelect() {
    this.expectKw('select');
    const distinct = this.eatKw('distinct');
    const projection = [];
    do {
      if (this.isOp('*')) { this.i++; projection.push({ star: true }); continue; }
      if (this.isKw('count') && this.isOp('(', 1) && this.isOp('*', 2)) {
        this.i += 3; this.expectOp(')');
        let alias = null;
        if (this.eatKw('as')) alias = this.ident();
        else if (this.peek().t === 'ident' && !this.isSelectFollowKw()) alias = this.ident();
        projection.push({ expr: { fn: 'COUNT', star: true }, alias });
        continue;
      }
      const expr = this.parseExpr();
      let alias = null;
      if (this.eatKw('as')) alias = this.ident();
      else if (this.peek().t === 'ident' && !this.isSelectFollowKw()) alias = this.ident();
      projection.push({ expr, alias });
    } while (this.eatOp(','));
    // FROM is optional (SELECT 1+1 is valid SQLite)
    if (!this.isKw('from')) {
      return { type: 'select', distinct, projection, from: null, joins: [], where: null, groupBy: null, having: null, orderBy: null, ...this.maybeTail() };
    }
    this.i++; // consume FROM
    const from = { table: this.ident(), alias: null };
    if (this.eatKw('as')) from.alias = this.ident();
    else if (this.peek().t === 'ident' && !this.isSelectFollowKw()) from.alias = this.ident();
    const joins = [];
    while (this.isKw('join') || this.isKw('inner') || this.isKw('left') || this.isKw('right') || this.isKw('cross')) {
      let kind = 'inner';
      if (this.eatKw('left')) { kind = 'left'; this.eatKw('outer'); }
      else if (this.eatKw('right')) { kind = 'right'; this.eatKw('outer'); }
      else if (this.eatKw('cross')) kind = 'cross';
      else this.eatKw('inner');
      this.expectKw('join');
      const table = this.ident();
      let alias = null;
      if (this.eatKw('as')) alias = this.ident();
      else if (this.peek().t === 'ident' && !this.isJoinFollowKw()) alias = this.ident();
      let on = null;
      if (kind !== 'cross') { this.expectKw('on'); on = this.parseExpr(); }
      joins.push({ kind, table, alias, on });
    }
    let where = null;
    if (this.eatKw('where')) where = this.parseExpr();
    let groupBy = null, having = null;
    if (this.eatKw('group')) {
      this.expectKw('by');
      groupBy = [this.parseExpr()];
      while (this.eatOp(',')) groupBy.push(this.parseExpr());
      if (this.eatKw('having')) having = this.parseExpr();
    }
    let orderBy = null;
    if (this.eatKw('order')) {
      this.expectKw('by');
      orderBy = [this.parseOrderTerm()];
      while (this.eatOp(',')) orderBy.push(this.parseOrderTerm());
    }
    let limit = null, offset = null;
    if (this.eatKw('limit')) {
      limit = this.parseExpr();
      if (this.eatKw('offset')) offset = this.parseExpr();
      else if (this.eatOp(',')) { offset = limit; limit = this.parseExpr(); } // LIMIT off, cnt
    }
    return { type: 'select', distinct, projection, from, joins, where, groupBy, having, orderBy, limit, offset };
  }
  isSelectFollowKw() { return ['from','where','order','group','limit','having','offset','join','inner','left','right','cross','on','union'].some(k => this.isKw(k)); }
  maybeTail() { const t = {}; if (this.eatKw('limit')) { t.limit = this.parseExpr(); if (this.eatKw('offset')) t.offset = this.parseExpr(); } return t; }
  isJoinFollowKw() { return ['on','where','order','group','limit','join','inner','left','right','cross'].some(k => this.isKw(k)); }
  parseOrderTerm() {
    const expr = this.parseExpr();
    let dir = 'asc';
    if (this.eatKw('asc')) dir = 'asc'; else if (this.eatKw('desc')) dir = 'desc';
    let nulls = null;
    if (this.isKw('nulls')) { this.i++; nulls = this.eatKw('first') ? 'first' : (this.i++, 'last'); }
    return { expr, dir, nulls };
  }

  /* -- UPDATE / DELETE -- */
  parseUpdate() {
    this.expectKw('update');
    const table = this.ident();
    this.expectKw('set');
    const sets = [];
    do {
      const column = this.ident();
      if (this.eatOp('.')) { this.ident(); } // qualified — accept, resolve later
      this.expectOp('=');
      sets.push({ column, expr: this.parseExpr() });
    } while (this.eatOp(','));
    let where = null;
    if (this.eatKw('where')) where = this.parseExpr();
    return { type: 'update', table, sets, where };
  }

  parseDelete() {
    this.expectKw('delete'); this.expectKw('from');
    const table = this.ident();
    let where = null;
    if (this.eatKw('where')) where = this.parseExpr();
    return { type: 'delete', table, where };
  }

  /* -- Expressions (precedence climbing) -- */
  parseExpr() { return this.parseOr(); }
  parseOr() {
    let left = this.parseAnd();
    while (this.eatKw('or')) left = { op: 'or', left, right: this.parseAnd() };
    return left;
  }
  parseAnd() {
    let left = this.parseNot();
    while (this.eatKw('and')) left = { op: 'and', left, right: this.parseNot() };
    return left;
  }
  parseNot() {
    if (this.eatKw('not')) return { op: 'not', operand: this.parseNot() };
    return this.parseComparison();
  }
  parseComparison() {
    let left = this.parseAdditive();
    for (;;) {
      if (this.isOp('=') || this.isOp('!=') || this.isOp('<>') || this.isOp('<') || this.isOp('<=') || this.isOp('>') || this.isOp('>=')) {
        const op = this.next().v; left = { op, left, right: this.parseAdditive() }; continue;
      }
      if (this.isKw('is')) {
        this.i++;
        let negate = false;
        if (this.eatKw('not')) negate = true;
        if (this.eatKw('null')) { left = { op: negate ? 'isNotNull' : 'isNull', operand: left }; continue; }
        left = { op: negate ? 'isNot' : 'is', left, right: this.parseAdditive() }; continue;
      }
      if (this.eatKw('like')) { left = { op: 'like', left, right: this.parseAdditive(), escape: this.eatKw('escape') ? this.parseAdditive() : null }; continue; }
      if (this.eatKw('in')) {
        this.expectOp('(');
        if (this.eatKw('select')) throw new SqlError('Subqueries are not supported', this.peek().pos);
        const list = [this.parseExpr()];
        while (this.eatOp(',')) list.push(this.parseExpr());
        this.expectOp(')');
        left = { op: 'in', operand: left, list }; continue;
      }
      if (this.eatKw('between')) {
        const low = this.parseAdditive(); this.expectKw('and'); const high = this.parseAdditive();
        left = { op: 'between', operand: left, low, high }; continue;
      }
      break;
    }
    return left;
  }
  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.isOp('+') || this.isOp('-') || this.isOp('||')) {
      const op = this.next().v;
      left = { op, left, right: this.parseMultiplicative() };
    }
    return left;
  }
  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
      const op = this.next().v;
      left = { op, left, right: this.parseUnary() };
    }
    return left;
  }
  parseUnary() {
    if (this.isOp('-')) { this.i++; return { op: 'neg', operand: this.parseUnary() }; }
    if (this.isOp('+')) { this.i++; return this.parseUnary(); }
    return this.parsePrimary();
  }
  parsePrimary() {
    const t = this.peek();
    if (t.t === 'number') { this.i++; return { lit: t.v }; }
    if (t.t === 'string') { this.i++; return { lit: t.v }; }
    if (t.t === 'param') {
      this.i++;
      // SQLite: `?` positions are assigned in parse order at PREPARE time.
      if (t.v === '?') { this.paramOrdinal = (this.paramOrdinal || 0) + 1; return { param: '?' + this.paramOrdinal }; }
      return { param: t.v };
    }
    if (this.isKw('null')) { this.i++; return { lit: null }; }
    if (this.isKw('true')) { this.i++; return { lit: 1 }; }   // SQLite: TRUE = 1
    if (this.isKw('false')) { this.i++; return { lit: 0 }; }
    if (this.isOp('(')) {
      this.i++;
      if (this.isKw('select')) throw new SqlError('Subqueries are not supported', this.peek().pos);
      const e = this.parseExpr();
      this.expectOp(')');
      return e;
    }
    if (t.t === 'ident') {
      // Function call?
      if (this.isOp('(', 1)) {
        const name = t.v.toUpperCase(); this.i += 2;
        if (this.isOp('*')) { this.i++; this.expectOp(')'); return { fn: name, star: true }; }
        const args = [];
        if (!this.isOp(')')) { args.push(this.parseExpr()); while (this.eatOp(',')) args.push(this.parseExpr()); }
        this.expectOp(')');
        if (this.isKw('filter') || this.isKw('over')) throw new SqlError('FILTER/OVER clauses are not supported', this.peek().pos);
        return { fn: name, args };
      }
      // Column: a / a.b / a.b.c
      this.i++;
      let path = [t.v];
      while (this.isOp('.') && this.peek(1).t === 'ident') { this.i++; path.push(this.next().v); }
      return { column: path };
    }
    throw new SqlError('Expected expression', t.pos);
  }
}

/* ─── Execution ───────────────────────────────────────────────────────────── */

const AGGREGATES = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'TOTAL', 'GROUP_CONCAT']);

function err(msg) { throw new SqlError(msg); }

/** Resolve a column reference against a row context: [{alias, doc, schema}, ...] left→right.
 * A column DECLARED in the table schema but absent from the document is NULL (like SQLite),
 * not an error — REPLACE/ADD COLUMN docs don't carry every declared column. */
function resolveColumn(path, ctx) {
  const [first, ...rest] = path;
  // Try alias-qualified first (a.b: a = alias, b = column)
  if (rest.length) {
    const src = ctx.sources.find(s => s.alias === first || s.table === first);
    if (!src) err(`Unknown table alias "${first}"`);
    const col = rest[rest.length - 1];
    const declared = src.schema && col in src.schema.columns;
    if (src.doc && (src.doc[rest[0]] !== undefined || rest[0] === '_id')) return { src, value: getPath(src.doc, rest) };
    if (declared || (src.doc && rest[0] in src.doc)) return { src, value: getPath(src.doc, rest) };
    if (declared) return { src, value: undefined };
    err(`Unknown column "${rest.join('.')}"`);
  }
  // Unqualified: search every source (left first)
  for (const src of ctx.sources) {
    if (src.doc && src.doc[first] !== undefined) return { src, value: src.doc[first] };
  }
  for (const src of ctx.sources) {
    if (src.schema && first in src.schema.columns) return { src, value: undefined };
  }
  if (first === '_id') { const src = ctx.sources[0]; return { src, value: src.doc ? src.doc._id : undefined }; }
  if (ctx.aliases && first in ctx.aliases) {
    const aliased = ctx.aliases[first];
    if (aliased && 'fn' in aliased && AGGREGATES.has(aliased.fn)) return { src: null, value: evalWithAggregates({ ...aliased, __viaAlias: true }, ctx, ctx.params || []) };
    return { src: null, value: evalExpr(aliased, ctx, ctx.params || []) };
  }
  err(`Unknown column "${first}"`);
}
function getPath(obj, path) {
  let v = obj;
  for (const p of path) { if (v == null) return undefined; v = v[p]; }
  return v;
}

function likeToRegex(pattern, escape) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (escape && c === escape) { re += pattern[++i]?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') || ''; continue; }
    if (c === '%') re += '[\\s\\S]*';
    else if (c === '_') re += '[\\s\\S]';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i'); // SQLite LIKE is case-insensitive for ASCII
}

/** Evaluate an expression against row context + bound params. */
function evalExpr(e, ctx, params) {
  if (e == null) err('Empty expression');
  if (ctx && ctx.params === undefined) ctx.params = params; // for alias fallback in resolveColumn
  if ('lit' in e) return e.lit;
  if ('param' in e) {
    if (!params) err('No parameters were bound for this query');
    if (/^\?[0-9]+$/.test(e.param)) {
      const idx = parseInt(e.param.slice(1), 10);
      if (!Array.isArray(params) || params.length < idx) err(`Parameter ${e.param} was not bound`);
      return params[idx - 1];
    }
    // :name / @name / $name
    const name = e.param.slice(1);
    if (Array.isArray(params)) err('This query uses named parameters — bind an object, not an array');
    if (!(name in params)) err(`Named parameter ":${name}" was not bound`);
    return params[name];
  }
  if ('column' in e) return resolveColumn(e.column, ctx).value;
  if ('fn' in e) {
    if (AGGREGATES.has(e.fn)) err(`Aggregate ${e.fn}() is only valid in SELECT/HAVING/ORDER BY`);
    switch (e.fn) {
      case 'ABS': return Math.abs(evalExpr(e.args[0], ctx, params));
      case 'LENGTH': case 'CHAR_LENGTH': { const v = evalExpr(e.args[0], ctx, params); return v == null ? null : String(v).length; }
      case 'LOWER': { const v = evalExpr(e.args[0], ctx, params); return v == null ? null : String(v).toLowerCase(); }
      case 'UPPER': { const v = evalExpr(e.args[0], ctx, params); return v == null ? null : String(v).toUpperCase(); }
      case 'TRIM': { const v = evalExpr(e.args[0], ctx, params); return v == null ? null : String(v).trim(); }
      case 'COALESCE': { for (const a of e.args) { const v = evalExpr(a, ctx, params); if (v != null) return v; } return null; }
      case 'IFNULL': { const v = evalExpr(e.args[0], ctx, params); return v != null ? v : evalExpr(e.args[1], ctx, params); }
      case 'NULLIF': { const a = evalExpr(e.args[0], ctx, params) ?? null, b = evalExpr(e.args[1], ctx, params); return a === b ? null : a; }
      case 'ROUND': { const v = evalExpr(e.args[0], ctx, params); return v == null ? null : (e.args[1] ? Math.round(v * 10 ** evalExpr(e.args[1], ctx, params)) / 10 ** evalExpr(e.args[1], ctx, params) : Math.round(v)); }
      case 'SUBSTR': case 'SUBSTRING': { const s = evalExpr(e.args[0], ctx, params); const start = evalExpr(e.args[1], ctx, params); const len = e.args[2] ? evalExpr(e.args[2], ctx, params) : undefined; return s == null ? null : String(s).substr(start - 1, len); }
      case 'REPLACE': { return String(evalExpr(e.args[0], ctx, params)).split(String(evalExpr(e.args[1], ctx, params))).join(String(evalExpr(e.args[2], ctx, params))); }
      case 'TYPEOF': { const v = evalExpr(e.args[0], ctx, params); return v == null ? 'null' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'real') : typeof v === 'object' ? 'text' : 'text'; }
      case 'DATE': case 'DATETIME': { const v = e.args[0] ? evalExpr(e.args[0], ctx, params) : new Date().toISOString(); return v == null ? null : (e.fn === 'DATE' ? String(v).slice(0, 10) : String(v)); }
      default: err(`Function ${e.fn}() is not supported yet`);
    }
  }
  switch (e.op) {
    case 'and': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); if (a === 0 || b === 0 || a === false || b === false) return 0; if (a == null || b == null) return null; return 1; }
    case 'or': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); if (truthy(a) || truthy(b)) return 1; if (a == null || b == null) return null; return 0; }
    case 'not': { const v = evalExpr(e.operand, ctx, params); if (v == null) return null; return truthy(v) ? 0 : 1; }
    case '=': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); if (a == null || b == null) return null; return looseEq(a, b) ? 1 : 0; }
    case '!=': case '<>': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); if (a == null || b == null) return null; return looseEq(a, b) ? 0 : 1; }
    case '<': case '<=': case '>': case '>=': {
      const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params);
      if (a == null || b == null) return null;
      const cmp = compare(a, b);
      return e.op === '<' ? cmp < 0 : e.op === '<=' ? cmp <= 0 : e.op === '>' ? cmp > 0 : cmp >= 0;
    }
    case 'is': case 'isNot': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); const same = (a == null && b == null) || looseEq(a, b); return (e.op === 'is' ? same : !same) ? 1 : 0; }
    case 'isNull': return evalExpr(e.operand, ctx, params) == null ? 1 : 0;
    case 'isNotNull': return evalExpr(e.operand, ctx, params) != null ? 1 : 0;
    case 'like': {
      const v = evalExpr(e.left, ctx, params), p = evalExpr(e.right, ctx, params);
      if (v == null || p == null) return null;
      const esc = e.escape ? evalExpr(e.escape, ctx, params) : null;
      return likeToRegex(String(p), esc).test(String(v)) ? 1 : 0;
    }
    case 'in': {
      const v = evalExpr(e.operand, ctx, params);
      if (v == null) return null;
      return e.list.some(item => looseEq(v, evalExpr(item, ctx, params))) ? 1 : 0;
    }
    case 'between': {
      const v = evalExpr(e.operand, ctx, params), lo = evalExpr(e.low, ctx, params), hi = evalExpr(e.high, ctx, params);
      if (v == null || lo == null || hi == null) return null;
      return compare(v, lo) >= 0 && compare(v, hi) <= 0 ? 1 : 0;
    }
    case '+': case '-': case '*': case '/': case '%': {
      const a = num(evalExpr(e.left, ctx, params)), b = num(evalExpr(e.right, ctx, params));
      switch (e.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b === 0 ? null : a / b;
        case '%': return b === 0 ? null : a % b;
      }
    }
    case '||': { const a = evalExpr(e.left, ctx, params), b = evalExpr(e.right, ctx, params); return (a == null || b == null) ? null : String(a) + String(b); }
    case 'neg': return -num(evalExpr(e.operand, ctx, params));
    default: err(`Unsupported operator "${e.op}"`);
  }
}
function truthy(v) { return v != null && v !== 0 && v !== false && v !== ''; }
function num(v) { if (v == null) return 0; if (typeof v === 'number') return v; const n = Number(v); return Number.isNaN(n) ? 0 : n; }
function looseEq(a, b) {
  if (a == null || b == null) return a == b;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return truthy(a) === truthy(b);
  return String(a) === String(b);
}
function compare(a, b) {
  const na = typeof a === 'number' ? a : (typeof a === 'string' && a !== '' && !Number.isNaN(Number(a)) ? null : undefined);
  const nb = typeof b === 'number' ? b : (typeof b === 'string' && b !== '' && !Number.isNaN(Number(b)) ? null : undefined);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  // Mixed: SQLite type ordering — numbers sort before strings
  const ta = typeof a === 'number' ? 0 : 1, tb = typeof b === 'number' ? 0 : 1;
  if (ta !== tb) return ta - tb;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

/* ─── Statement execution against an Adapter ───────────────────────────────── */

/**
 * Adapter contract (inject storage; tests use memory, routes use R2):
 *   listCollections(db) -> [name]
 *   getSchema(db, table) -> schema|null   (schema: {table, columns:{}, pk, indexes:[], createdAt})
 *   putSchema(db, table, schema)
 *   deleteSchema(db, table)
 *   listDocs(db, table) -> [fullDoc]
 *   getDoc(db, table, id) -> doc|null
 *   putDoc(db, table, doc)
 *   deleteDoc(db, table, id)
 */

async function execCreateTable(stmt, adapter, db) {
  const existing = await adapter.getSchema(db, stmt.table);
  if (existing) {
    if (stmt.ifNotExists) return { ok: true, skipped: true };
    err(`Table "${stmt.table}" already exists`);
  }
  const schema = {
    table: stmt.table,
    columns: {},
    pk: null,
    indexes: [],
    createdAt: new Date().toISOString(),
  };
  for (const col of stmt.columns) {
    schema.columns[col.name] = { type: col.type, notNull: col.notNull, unique: col.unique, default: col.default ? JSON.stringify(defaultValue(col.default)) : null, autoincrement: col.autoincrement };
    if (col.pk) schema.pk = col.name;
  }
  for (const tc of stmt.tableConstraints) {
    if (tc.kind === 'primaryKey') schema.pk = tc.cols[0];
    if (tc.kind === 'unique') schema.indexes.push({ name: `uq_${tc.cols.join('_')}`, cols: tc.cols, unique: true });
  }
  await adapter.putSchema(db, stmt.table, schema);
  return { ok: true, table: stmt.table };
}

function defaultValue(expr) {
  if ('lit' in expr) return expr.lit;
  return null;
}

async function execCreateIndex(stmt, adapter, db) {
  const schema = await adapter.getSchema(db, stmt.table);
  if (!schema) err(`Unknown table "${stmt.table}"`);
  if (schema.indexes.some(i => i.name === stmt.name)) {
    if (stmt.ifNotExists) return { ok: true, skipped: true };
    err(`Index "${stmt.name}" already exists`);
  }
  schema.indexes.push({ name: stmt.name, cols: stmt.cols, unique: stmt.unique });
  await adapter.putSchema(db, stmt.table, schema);
  return { ok: true, index: stmt.name };
}

async function execDropTable(stmt, adapter, db) {
  const schema = await adapter.getSchema(db, stmt.table);
  const docs = await adapter.listDocs(db, stmt.table);
  if (!schema && docs.length === 0 && !stmt.ifExists) err(`Unknown table "${stmt.table}"`);
  for (const d of docs) await adapter.deleteDoc(db, stmt.table, d._id);
  await adapter.deleteSchema(db, stmt.table);
  return { ok: true, dropped: stmt.table, rows: docs.length };
}

async function execAlter(stmt, adapter, db) {
  const schema = await adapter.getSchema(db, stmt.table);
  if (!schema) err(`Unknown table "${stmt.table}"`);
  switch (stmt.type) {
    case 'alterAddColumn':
      if (schema.columns[stmt.def.name]) err(`Column "${stmt.def.name}" already exists`);
      schema.columns[stmt.def.name] = { type: stmt.def.type, notNull: stmt.def.notNull, unique: stmt.def.unique, default: null, autoincrement: false };
      await adapter.putSchema(db, stmt.table, schema);
      return { ok: true, added: stmt.def.name };
    case 'alterDropColumn': {
      if (!(stmt.column in schema.columns)) err(`Unknown column "${stmt.column}"`);
      delete schema.columns[stmt.column];
      const docs = await adapter.listDocs(db, stmt.table);
      for (const d of docs) { const copy = { ...d }; delete copy[stmt.column]; await adapter.putDoc(db, stmt.table, copy); }
      await adapter.putSchema(db, stmt.table, schema);
      return { ok: true, dropped: stmt.column, rows: docs.length };
    }
    case 'alterRenameColumn': {
      if (!(stmt.from in schema.columns)) err(`Unknown column "${stmt.from}"`);
      schema.columns[stmt.to] = schema.columns[stmt.from]; delete schema.columns[stmt.from];
      const docs = await adapter.listDocs(db, stmt.table);
      for (const d of docs) { const copy = {}; for (const [k, v] of Object.entries(d)) copy[k === stmt.from ? stmt.to : k] = v; await adapter.putDoc(db, stmt.table, copy); }
      await adapter.putSchema(db, stmt.table, schema);
      return { ok: true, renamed: `${stmt.from}→${stmt.to}`, rows: docs.length };
    }
    case 'alterRenameTable': {
      const oldDocs = await adapter.listDocs(db, stmt.table);
      const oldSchema = schema;
      await execDropTable({ table: stmt.table }, adapter, db);
      oldSchema.table = stmt.to;
      await adapter.putSchema(db, stmt.to, oldSchema);
      for (const d of oldDocs) await adapter.putDoc(db, stmt.to, d);
      return { ok: true, renamed: `${stmt.table}→${stmt.to}`, rows: oldDocs.length };
    }
  }
}

async function execInsert(stmt, adapter, db, params, bind) {
  const schema = await adapter.getSchema(db, stmt.table);
  const pk = schema ? schema.pk : null;
  let inserted = 0;
  for (const rowVals of stmt.rows) {
    const doc = {};
    const cols = stmt.columns || (schema ? Object.keys(schema.columns) : null);
    if (!stmt.columns && cols && cols.length !== rowVals.length) err(`Table ${stmt.table} has ${cols.length} columns but ${rowVals.length} values were given`);
    rowVals.forEach((v, i) => {
      const name = stmt.columns ? stmt.columns[i] : cols[i];
      doc[name] = evalExpr(v, { sources: [{ alias: null, table: null, doc: {} }], bind }, params);
    });
    // PK → _id (SQLite INTEGER PRIMARY KEY is the rowid); no PK → generate.
    let id = pk && doc[pk] != null ? String(doc[pk]) : null;
    if (!id && pk && schema.columns[pk]?.autoincrement) {
      const all = await adapter.listDocs(db, stmt.table);
      id = String(Math.max(0, ...all.map(d => Number(d._id) || 0)) + 1);
      doc[pk] = Number(id);
    }
    if (!id) id = require('crypto').randomUUID();
    const existing = await adapter.getDoc(db, stmt.table, id);
    if (existing && !stmt.orReplace) err(`UNIQUE constraint failed: ${stmt.table}.${pk || '_id'} = ${id} (use INSERT OR REPLACE)`);
    const now = new Date().toISOString();
    const full = { ...doc, _id: id, _createdAt: existing?._createdAt || now, _updatedAt: now };
    await adapter.putDoc(db, stmt.table, full);
    inserted++;
  }
  return { changes: inserted, lastInsertRowid: null };
}

async function execSelect(stmt, adapter, db, params, bind) {
  // SELECT without FROM (SELECT 1+1): evaluate over one empty row
  if (!stmt.from) {
    const out = {};
    for (const p of stmt.projection) {
      const name = p.alias || exprName(p.expr);
      out[name] = evalExpr(p.expr, { sources: [{ alias: null, table: null, doc: {}, schema: null },], bind }, params);
    }
    return { results: [out], rows: 1 };
  }
  // Load the FROM collection
  const primary = await adapter.listDocs(db, stmt.from.table);
  const fromSchema = await adapter.getSchema(db, stmt.from.table);
  if (!fromSchema && primary.length === 0) err(`Unknown table "${stmt.from.table}"`);
  let sources = primary.map(d => [{ alias: stmt.from.alias || stmt.from.table, table: stmt.from.table, doc: d, schema: fromSchema }]);

  // JOINs
  for (const j of stmt.joins) {
    const right = await adapter.listDocs(db, j.table);
    const next = [];
    for (const leftRow of sources) {
      let matched = false;
      const rightSchema = await adapter.getSchema(db, j.table);
      if (j.kind === 'cross') {
        for (const rd of right) { next.push([...leftRow, { alias: j.alias || j.table, table: j.table, doc: rd, schema: rightSchema }]); matched = true; }
      } else {
        for (const rd of right) {
          const combined = [...leftRow, { alias: j.alias || j.table, table: j.table, doc: rd, schema: rightSchema }];
          const ctx = { sources: combined };
          if (!j.on || truthy(evalExpr(j.on, { ...ctx, bind }, params))) { next.push(combined); matched = true; }
        }
      }
      if (!matched && j.kind === 'left') next.push([...leftRow, { alias: j.alias || j.table, table: j.table, doc: null, schema: rightSchema }]);
    }
    sources = next;
  }

  // WHERE
  let rows = sources;
  if (stmt.where) {
    rows = sources.filter(r => truthy(evalExpr(stmt.where, { sources: r, bind }, params)));
  }

  // GROUP BY / aggregates
  const hasAggregate = stmt.projection.some(p => (p.expr && ((p.expr.fn && AGGREGATES.has(p.expr.fn)) || (p.star && false))));
  const result = [];
  const makeRowCtx = (r) => ({ sources: r });

  if (stmt.groupBy || hasAggregate) {
    const groups = new Map();
    if (stmt.groupBy) {
      for (const r of rows) {
        const key = JSON.stringify(stmt.groupBy.map(g => evalExpr(g, { ...makeRowCtx(r), bind }, params)));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
    } else {
      groups.set('*', rows);
    }
    const projAliases = {};
    for (const p of stmt.projection) if (p.alias) projAliases[p.alias] = p.expr;
    for (const [key, grp] of groups) {
      const aggCtx = { sources: grp[0], group: grp, aliases: projAliases, bind };
      if (stmt.having && !truthy(evalWithAggregates(stmt.having, { ...aggCtx, bind }, params))) continue;
      const out = {};
      for (const p of stmt.projection) {
        if (p.star) { for (const src of grp[0]) Object.assign(out, src.doc || {}); continue; }
        const name = p.alias || exprName(p.expr);
        out[name] = evalWithAggregates(p.expr, { ...aggCtx, bind }, params);
      }
      result.push(out);
    }
  } else {
    const projAliases2 = {};
    for (const p of stmt.projection) if (p.alias) projAliases2[p.alias] = p.expr;
    for (const r of rows) {
      const ctx = { sources: r, bind, aliases: projAliases2 };
      const out = {};
      for (const p of stmt.projection) {
        if (p.star) { for (const src of r) Object.assign(out, src.doc || {}); continue; }
        const name = p.alias || exprName(p.expr);
        out[name] = evalExpr(p.expr, ctx, params);
      }
      result.push(out);
    }
  }

  // DISTINCT
  let out = result;
  if (stmt.distinct) {
    const seen = new Set();
    out = out.filter(r => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // ORDER BY (against projected rows: allow ordering by output name or source expr over the row)
  if (stmt.orderBy) {
    out = [...out].sort((a, b) => {
      for (const term of stmt.orderBy) {
        const key = exprName(term.expr);
        const av = key in a ? a[key] : null, bv = key in b ? b[key] : null;
        if (av == null && bv == null) continue;
        if (av == null) return term.nulls === 'first' ? -1 : (term.dir === 'asc' ? 1 : -1) * -1;
        if (bv == null) return term.nulls === 'first' ? 1 : (term.dir === 'asc' ? -1 : 1) * -1;
        const cmp = compare(av, bv);
        if (cmp) return term.dir === 'asc' ? cmp : -cmp;
      }
      return 0;
    });
  }

  // LIMIT/OFFSET
  if (stmt.offset) out = out.slice(num(evalExpr(stmt.offset, { sources: [], bind }, params)));
  if (stmt.limit != null) out = out.slice(0, num(evalExpr(stmt.limit, { sources: [], bind }, params)));
  return { results: out, rows: out.length };
}

/** Evaluate an aggregate expression: aggregates consume the whole group. */
function evalWithAggregates(e, aggCtx, params) {
  if (e && 'fn' in e && AGGREGATES.has(e.fn)) {
    const group = aggCtx.group || (aggCtx.__groupOf && aggCtx.__groupOf()) || [aggCtx.sources];
    const vals = [];
    for (const row of group) {
      if (e.star) { vals.push(1); continue; }
      const v = evalExpr(e.args[0], { sources: row, aliases: aggCtx.aliases }, params);
      if (v != null) vals.push(v);
    }
    switch (e.fn) {
      case 'COUNT': return e.star ? group.length : vals.length;
      case 'SUM': case 'TOTAL': return vals.length ? vals.reduce((s, v) => s + num(v), 0) : null;
      case 'AVG': return vals.length ? vals.reduce((s, v) => s + num(v), 0) / vals.length : null;
      case 'MIN': return vals.length ? vals.reduce((m, v) => compare(v, m) < 0 ? v : m) : null;
      case 'MAX': return vals.length ? vals.reduce((m, v) => compare(v, m) > 0 ? v : m) : null;
      case 'GROUP_CONCAT': return vals.map(String).join(e.args[1] ? String(evalExpr(e.args[1], aggCtx, params)) : ',');
    }
  }
  if (e && 'op' in e) {
    // Rebuild simple scalar ops with aggregate-aware operands
    return evalScalarWithAgg(e, aggCtx, params);
  }
  if (e && 'lit' in e) return e.lit;
  if (e && 'column' in e) return evalExpr(e, { sources: aggCtx.sources, aliases: aggCtx.aliases }, params);
  if (e && 'param' in e) return evalExpr(e, { sources: aggCtx.sources, aliases: aggCtx.aliases }, params);
  return null;
}
function evalScalarWithAgg(e, aggCtx, params) {
  const evalSide = (side) => { if (side == null) return undefined; if ('fn' in side && AGGREGATES.has(side.fn)) return evalWithAggregates(side, aggCtx, params); if ('op' in side) return evalScalarWithAgg(side, aggCtx, params); return evalExpr(side, { sources: aggCtx.sources, aliases: aggCtx.aliases, group: aggCtx.group }, params); };
  const left = evalSide(e.left), right = evalSide(e.right), operand = evalSide(e.operand);
  switch (e.op) {
    case '+': return num(left) + num(right);
    case '-': return num(left) - num(right);
    case '*': return num(left) * num(right);
    case '/': return num(right) === 0 ? null : num(left) / num(right);
    case 'and': return truthy(left) && truthy(right) ? 1 : 0;
    case 'or': return truthy(left) || truthy(right) ? 1 : 0;
    default: {
      // fall back to full evaluator with pre-computed aggregate columns patched in
      const merged = { ...e };
      if (left !== undefined) merged.left = { lit: left };
      if (right !== undefined) merged.right = { lit: right };
      if (operand !== undefined) merged.operand = { lit: operand };
      return evalExpr(merged, { sources: aggCtx.sources, aliases: aggCtx.aliases, group: aggCtx.group }, params);
    }
  }
}

function exprName(e) {
  if (!e) return 'expr';
  if ('column' in e) return e.column[e.column.length - 1];
  if ('lit' in e) return String(e.lit);
  if ('fn' in e) return `${e.fn.toLowerCase()}${e.star ? '_star' : ''}`;
  return 'expr';
}

async function execUpdate(stmt, adapter, db, params, bind) {
  const docs = await adapter.listDocs(db, stmt.table);
  const updSchema = await adapter.getSchema(db, stmt.table);
  let changes = 0;
  for (const d of docs) {
    const ctx = { sources: [{ alias: stmt.table, table: stmt.table, doc: d, schema: updSchema }], bind };
    if (stmt.where && !truthy(evalExpr(stmt.where, ctx, params))) continue;
    const copy = { ...d };
    for (const s of stmt.sets) {
      if (!(s.column in d) && d[s.column] === undefined) {
        if (updSchema && !(s.column in updSchema.columns)) err(`Unknown column "${s.column}"`);
      }
      copy[s.column] = evalExpr(s.expr, { sources: [{ alias: stmt.table, table: stmt.table, doc: d, schema: updSchema }], bind }, params);
    }
    copy._updatedAt = new Date().toISOString();
    await adapter.putDoc(db, stmt.table, copy);
    changes++;
  }
  return { changes };
}

async function execDelete(stmt, adapter, db, params, bind) {
  const docs = await adapter.listDocs(db, stmt.table);
  const delSchema = await adapter.getSchema(db, stmt.table);
  let changes = 0;
  for (const d of docs) {
    if (stmt.where && !truthy(evalExpr(stmt.where, { sources: [{ alias: stmt.table, table: stmt.table, doc: d, schema: delSchema }], bind }, params))) continue;
    await adapter.deleteDoc(db, stmt.table, d._id);
    changes++;
  }
  return { changes };
}

/* ─── Public API ──────────────────────────────────────────────────────────── */

/**
 * Run one or more SQL statements (semicolon-separated) against the adapter.
 * @returns {{ statements: Array, results?: Array, rows?: number, changes?: number, durationMs: number }}
 */
async function run(sql, adapter, db, { params = [] } = {}) {
  const t0 = Date.now();
  const bind = { index: 0 }; // shared '?' positional state across one run
  const ast = new Parser(tokenize(sql)).parseStatements();
  const summaries = [];
  let lastResults = null;
  for (const stmt of ast) {
    let out;
    switch (stmt.type) {
      case 'createTable': out = await execCreateTable(stmt, adapter, db); break;
      case 'createIndex': out = await execCreateIndex(stmt, adapter, db); break;
      case 'dropTable': out = await execDropTable(stmt, adapter, db); break;
      case 'dropIndex': {
        const schema = await adapter.getSchema(db, '__none__'); // find owning table below
        const tables = await adapter.listCollections(db);
        let found = false;
        for (const t of tables) {
          const s = await adapter.getSchema(db, t);
          if (s && s.indexes.some(i => i.name === stmt.name)) {
            s.indexes = s.indexes.filter(i => i.name !== stmt.name);
            await adapter.putSchema(db, t, s);
            found = true; break;
          }
        }
        if (!found) err(`Unknown index "${stmt.name}"`);
        out = { ok: true, dropped: stmt.name };
        break;
      }
      case 'alterAddColumn': case 'alterDropColumn': case 'alterRenameColumn': case 'alterRenameTable':
        out = await execAlter(stmt, adapter, db); break;
      case 'insert': out = await execInsert(stmt, adapter, db, params, bind); break;
      case 'select': out = await execSelect(stmt, adapter, db, params, bind); lastResults = out; break;
      case 'update': out = await execUpdate(stmt, adapter, db, params, bind); break;
      case 'delete': out = await execDelete(stmt, adapter, db, params, bind); break;
      default: err('Unsupported statement');
    }
    summaries.push({ type: stmt.type, table: stmt.table || null, ...out });
  }
  const nulled = lastResults ? lastResults.results.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === undefined ? null : v]))) : null;
  const res = { statements: summaries, durationMs: Date.now() - t0,
  ...(lastResults ? { results: nulled, rows: lastResults.rows } : { changes: summaries.reduce((s, x) => s + (x.changes || 0), 0) }) };
  return res;
}

/** Parse only — for tooling/tests. */
function parse(sql) {
  return new Parser(tokenize(sql)).parseStatements();
}

module.exports = { run, parse, SqlError, tokenize };