/**
 * secretsBridge.js — pull runtime secrets from the Cloudflare Secrets Bridge Worker at boot.
 *
 * The backend holds ONE bootstrap secret (BRIDGE_TOKEN) + the bridge URL. At startup it
 * POSTs to the bridge, which returns the secret map from Cloudflare Secrets Store. Fetched
 * values are merged into process.env (NOT overwriting anything already set locally, so a
 * local .env still wins for dev/debug). If the bridge is unreachable, we log and continue
 * on whatever env is already present — the server never fails to boot because of the bridge.
 *
 * Enable by setting in the environment (these two are the ONLY secrets that stay on the box):
 *   SECRETS_BRIDGE_URL   e.g. https://genofx-secrets-bridge.<subdomain>.workers.dev/secrets
 *                        (or a custom route like https://secrets.genofx.com/secrets)
 *   BRIDGE_TOKEN         the bootstrap bearer token (same value stored in Secrets Store)
 *
 * Usage — first line of server.js, before requiring anything that reads process.env:
 *   await require('./config/secretsBridge').loadSecrets();
 */

const DEFAULT_TIMEOUT_MS = 8000;

// Merge a { name: value } map into process.env (local value wins unless overwrite).
function mergeSecrets(secrets, overwrite) {
  let loaded = 0;
  for (const [k, v] of Object.entries(secrets || {})) {
    if (v == null || v === '') continue;
    if (overwrite || process.env[k] === undefined || process.env[k] === '') {
      process.env[k] = v;
      loaded++;
    }
  }
  // SMTP_USER mirrors AWS_ACCESS_KEY_ID for SES SMTP; keep them in sync if not set.
  if ((process.env.SMTP_USER === undefined || process.env.SMTP_USER === '') && process.env.AWS_ACCESS_KEY_ID) {
    process.env.SMTP_USER = process.env.AWS_ACCESS_KEY_ID;
  }
  return loaded;
}

/**
 * BLOCKING boot loader. Call at the very TOP of server.js, BEFORE requiring db/services
 * (db.js builds its pool from RDS_* at module-load, so secrets must be present first).
 * Uses curl via execFileSync so it completes synchronously before other modules load.
 */
function loadSecretsSync({ url, token, timeoutSec = 8 } = {}) {
  const bridgeUrl = url || process.env.SECRETS_BRIDGE_URL;
  const bridgeToken = token || process.env.BRIDGE_TOKEN;
  if (!bridgeUrl || !bridgeToken) {
    console.log('[secretsBridge] sync: not configured — using existing env');
    return { loaded: 0, source: 'local-env' };
  }
  try {
    const { execFileSync } = require('child_process');
    const out = execFileSync('curl', [
      '-s', '-4', '--max-time', String(timeoutSec),
      '-X', 'POST',
      '-H', `Authorization: Bearer ${bridgeToken}`,
      bridgeUrl,
    ], { encoding: 'utf8', timeout: (timeoutSec + 2) * 1000, maxBuffer: 1024 * 1024 });
    const data = JSON.parse(out);
    const loaded = mergeSecrets(data && data.secrets, false);
    console.log(`[secretsBridge] sync: loaded ${loaded} secrets from Cloudflare Secrets Store`);
    return { loaded, source: 'bridge' };
  } catch (e) {
    console.error(`[secretsBridge] sync: fetch failed (${e.message}) — falling back to existing env`);
    return { loaded: 0, source: 'fallback', error: e.message };
  }
}

async function loadSecrets({ url, token, timeoutMs = DEFAULT_TIMEOUT_MS, overwrite = false } = {}) {
  const bridgeUrl = url || process.env.SECRETS_BRIDGE_URL;
  const bridgeToken = token || process.env.BRIDGE_TOKEN;

  if (!bridgeUrl || !bridgeToken) {
    // Bridge not configured — run on local env (e.g. .env). This is intentional.
    console.log('[secretsBridge] not configured (SECRETS_BRIDGE_URL/BRIDGE_TOKEN unset) — using existing env');
    return { loaded: 0, source: 'local-env' };
  }

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(bridgeUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bridgeToken}`, 'Content-Type': 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.error(`[secretsBridge] bridge returned ${res.status} ${body.slice(0, 200)} — falling back to existing env`);
      return { loaded: 0, source: 'fallback', status: res.status };
    }
    const data = await res.json();
    const loaded = mergeSecrets(data && data.secrets, overwrite);
    console.log(`[secretsBridge] loaded ${loaded} secrets from Cloudflare Secrets Store`);
    return { loaded, source: 'bridge' };
  } catch (e) {
    console.error(`[secretsBridge] fetch failed (${e.message}) — falling back to existing env`);
    return { loaded: 0, source: 'fallback', error: e.message };
  } finally {
    clearTimeout(t);
  }
}

module.exports = { loadSecrets, loadSecretsSync };
