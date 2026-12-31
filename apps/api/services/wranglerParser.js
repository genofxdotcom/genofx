/**
 * wranglerParser — parse wrangler.toml (the TOML subset wrangler actually uses)
 * into a plain config object. Zero deps. Supports:
 *   key = "string" | 'string' | number | true/false | [array] | { inline }
 *   [section] and [[array-of-tables]] (d1_databases, r2_buckets, kv_namespaces,
 *   durable_objects.bindings, vars, env.*, routes, triggers.crons, ...)
 * Exotic-but-valid TOML degrades to strings/objects — never throws.
 */

/** Split on commas that are not inside quotes/brackets. */
function splitTop(s) {
  const parts = []; let depth = 0, q = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === q && s[i - 1] !== '\\') q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '[' || c === '{') { depth++; cur += c; continue; }
    if (c === ']' || c === '}') { depth--; cur += c; continue; }
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(x => x.trim()).filter(Boolean);
}

function parseValue(v) {
  v = v.trim();
  if (v.startsWith('"')) {
    let out = '', i = 1;
    while (i < v.length && v[i] !== '"') {
      if (v[i] === '\\' && i + 1 < v.length) { const c = v[i + 1]; out += c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c; i += 2; continue; }
      out += v[i]; i++;
    }
    return out;
  }
  if (v.startsWith("'")) { const end = v.indexOf("'", 1); return v.slice(1, end === -1 ? undefined : end); }
  if (v.startsWith('[')) {
    const inner = v.slice(1, v.lastIndexOf(']')).trim();
    if (!inner) return [];
    return splitTop(inner).map(parseValue);
  }
  if (v.startsWith('{')) {
    const inner = v.slice(1, v.lastIndexOf('}'));
    const obj = {};
    for (const pair of splitTop(inner)) {
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const k = pair.slice(0, eq).trim().replace(/^"|"$/g, '');
      obj[k] = parseValue(pair.slice(eq + 1));
    }
    return obj;
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return parseInt(v, 10);
  if (/^-?\d*\.\d+$/.test(v)) return parseFloat(v);
  return v;
}

/** Walk/create nested objects; returns the deepest container. */
function descend(obj, keyPath) {
  let o = obj;
  for (const k of keyPath) o = o[k] = o[k] || {};
  return o;
}

/**
 * @param {string} toml source text
 * @returns {object} config with name/main/compatibility_date/vars/
 *   d1_databases[]/r2_buckets[]/kv_namespaces[]/durable_objects/env.* etc.
 */
function parseWranglerToml(toml) {
  const config = {};
  const lines = String(toml || '').split('\n');
  let target = config;      // where plain key=value writes go
  let pending = '';         // multiline accumulation

  const needsMore = (v) => {
    const opens = (v.match(/[\[{]/g) || []).length, closes = (v.match(/[\]}]/g) || []).length;
    return opens > closes || (v.match(/"/g) || []).length % 2 === 1;
  };

  for (const raw of lines) {
    const line = pending ? pending + '\n' + raw.trim() : raw.trim();
    if (pending) { pending = ''; } else if (!line || line.startsWith('#')) continue;

    const secArr = /^\[\[(.+)\]\]$/.exec(line);
    const secOne = /^\[(.+)\]$/.exec(line);
    if (secArr) {
      const keyPath = secArr[1].split('.').map(s => s.trim().replace(/^"|"$/g, ''));
      const arrKey = keyPath.pop();
      const parent = keyPath.length ? descend(config, keyPath) : config;
      const arr = parent[arrKey] = Array.isArray(parent[arrKey]) ? parent[arrKey] : [];
      arr.push({});
      target = arr[arr.length - 1];
      continue;
    }
    if (secOne) {
      const keyPath = secOne[1].split('.').map(s => s.trim().replace(/^"|"$/g, ''));
      target = descend(config, keyPath);
      continue;
    }

    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^"|"$/g, '');
    let val = line.slice(eq + 1).trim();
    if (needsMore(val)) { pending = line; continue; }
    target[key] = parseValue(val);
  }
  return config;
}

module.exports = { parseWranglerToml };