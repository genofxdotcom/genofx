/**
 * GenofX Config Parser — reads genofx.toml from user repos
 *
 * File: genofx.toml (at repo root)
 * 
 * Format:
 *   [project]
 *   name = "my-app"
 *   type = "pages"  # "pages" | "function"
 *
 *   [build]
 *   command = "npm run build"
 *   install = "npm ci"
 *   output = "dist"
 *   node = "20"
 *
 *   [pages]
 *   slug = "my-app"
 *   framework = "react"
 *
 *   [function]
 *   runtime = "javascript"
 *   entry = "src/worker.ts"
 *   cron = "0 * * * *"
 *
 *   [env]
 *   API_URL = "https://api.example.com"
 *   PUBLIC_KEY = "pk_live_xxx"
 *
 *   [bindings]
 *   storage = true
 *   kv = true
 *   email = true
 *
 * This parser extracts config to pass to build/deploy pipeline.
 * Used by: buildService (reads from cloned repo) and deploy API (validates).
 */

const { log } = require('../utils/logger');

/**
 * Parse genofx.toml content into a structured config object.
 * Uses a simple TOML subset parser (no external deps).
 *
 * @param {string} content — raw file content
 * @returns {object} parsed config
 */
function parseGenofxToml(content) {
  if (!content || typeof content !== 'string') return {};

  const config = {};
  let currentSection = null;

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();

    // Skip comments and empty lines
    if (!line || line.startsWith('#')) continue;

    // Section header: [section]
    const sectionMatch = line.match(/^\[([a-z_]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1];
      if (!config[currentSection]) config[currentSection] = {};
      continue;
    }

    // Key-value: key = "value" or key = value or key = true/false/number
    const kvMatch = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
    if (kvMatch && currentSection) {
      const key = kvMatch[1];
      let value = kvMatch[2].trim();

      // Parse value type
      if (value === 'true') value = true;
      else if (value === 'false') value = false;
      else if (/^\d+$/.test(value)) value = parseInt(value, 10);
      else if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
      else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);

      config[currentSection][key] = value;
    }
  }

  return config;
}

/**
 * Validate a parsed genofx.toml config.
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateConfig(config) {
  const errors = [];

  if (config.project) {
    if (config.project.type && !['pages', 'function'].includes(config.project.type)) {
      errors.push(`Invalid project type: "${config.project.type}". Must be "pages" or "function".`);
    }
  }

  if (config.build) {
    if (config.build.node && !['18', '20', '22'].includes(String(config.build.node))) {
      errors.push(`Unsupported Node version: "${config.build.node}". Supported: 18, 20, 22.`);
    }
  }

  if (config.function) {
    if (config.function.runtime && !['javascript', 'typescript'].includes(config.function.runtime)) {
      errors.push(`Unsupported runtime: "${config.function.runtime}". Supported: javascript, typescript.`);
    }
  }

  if (config.bindings) {
    const validBindings = ['storage', 'kv', 'email', 'db'];
    for (const key of Object.keys(config.bindings)) {
      if (!validBindings.includes(key)) {
        errors.push(`Unknown binding: "${key}". Valid: ${validBindings.join(', ')}.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Merge genofx.toml config with existing project/function settings.
 * Config file values take precedence over DB values.
 *
 * @param {object} config — parsed genofx.toml
 * @param {object} existing — current DB record
 * @returns {object} merged settings for build/deploy
 */
function mergeConfig(config, existing = {}) {
  return {
    name: config.project?.name || existing.name,
    type: config.project?.type || existing.type || 'pages',
    build: {
      command: config.build?.command || existing.build_command || 'npm run build',
      install: config.build?.install || existing.install_command || 'npm ci',
      output: config.build?.output || existing.output_dir || 'dist',
      node: config.build?.node || existing.node_version || '20',
    },
    pages: {
      slug: config.pages?.slug || existing.slug,
      framework: config.pages?.framework || existing.framework,
    },
    function: {
      runtime: config.function?.runtime || existing.runtime || 'javascript',
      entry: config.function?.entry || 'index.js',
      cron: config.function?.cron || existing.cron,
    },
    env: config.env || {},
    bindings: config.bindings || {},
  };
}

/**
 * Parse a wrangler.toml (Cloudflare Workers/Pages config) into the SAME internal
 * shape as genofx.toml, so the deploy pipeline can consume either. Non-breaking:
 * genofx.toml still works; this is additive for hosting CF-native projects.
 *
 * Field mapping:
 *   name                       -> project.name
 *   main                       -> function.entry
 *   compatibility_date         -> (ignored)
 *   [triggers] crons = ["..."] -> function.cron (first entry)
 *   [vars]                     -> env
 *   [[r2_buckets]]             -> bindings.storage = true
 *   [[kv_namespaces]]          -> bindings.kv = true
 *   [[d1_databases]]           -> bindings.db = true
 *   [build] command            -> build.command
 *   pages_build_output_dir     -> build.output
 */
function parseWranglerToml(content) {
  if (!content || typeof content !== 'string') return {};

  const out = { project: {}, build: {}, function: {}, env: {}, bindings: {}, pages: {} };
  let section = null;      // e.g. 'vars', 'build', 'triggers'
  let inArrayTable = null; // e.g. 'r2_buckets' for [[r2_buckets]]

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // [[array_table]]
    const arr = line.match(/^\[\[([a-z0-9_]+)\]\]$/i);
    if (arr) {
      inArrayTable = arr[1];
      if (inArrayTable === 'r2_buckets') out.bindings.storage = true;
      else if (inArrayTable === 'kv_namespaces') out.bindings.kv = true;
      else if (inArrayTable === 'd1_databases') out.bindings.db = true;
      section = null;
      continue;
    }
    // [section]
    const sec = line.match(/^\[([a-z0-9_.]+)\]$/i);
    if (sec) { section = sec[1]; inArrayTable = null; continue; }

    // key = value
    const kv = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1];
    let value = kv[2].trim();
    // arrays: crons = ["0 * * * *"]
    const arrMatch = value.match(/^\[(.*)\]$/);
    if (arrMatch) {
      value = arrMatch[1].split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else if (value === 'true') value = true;
    else if (value === 'false') value = false;
    else if (/^\d+$/.test(value)) value = parseInt(value, 10);
    else value = value.replace(/^["']|["']$/g, '');

    if (!section && !inArrayTable) {
      // top-level keys
      if (key === 'name') out.project.name = value;
      else if (key === 'main') out.function.entry = value;
      else if (key === 'pages_build_output_dir') out.build.output = value;
    } else if (section === 'vars') {
      out.env[key] = value;
    } else if (section === 'build') {
      if (key === 'command') out.build.command = value;
    } else if (section === 'triggers') {
      if (key === 'crons' && Array.isArray(value) && value.length) out.function.cron = value[0];
    }
  }
  return out;
}

/**
 * Parse a config by filename — dispatches to wrangler.toml or genofx.toml.
 * @param {string} filename e.g. 'wrangler.toml' | 'genofx.toml'
 * @param {string} content
 */
function parseConfig(filename, content) {
  const f = String(filename || '').toLowerCase();
  if (f.endsWith('wrangler.toml') || f.endsWith('wrangler.jsonc') || f === 'wrangler') {
    return parseWranglerToml(content);
  }
  return parseGenofxToml(content);
}

module.exports = { parseGenofxToml, parseWranglerToml, parseConfig, validateConfig, mergeConfig };
