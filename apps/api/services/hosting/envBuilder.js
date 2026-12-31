/**
 * envBuilder.js — atomic env delivery for docker run.
 *
 * Env goes in `docker run -e` at CREATE time — it cannot silently fail to arrive
 * the way API-patched env can (the old failure mode). Rules (from OpenShip):
 *   - `PATH` is stripped from user env: docker Env REPLACES the image's PATH,
 *     a user-set PATH kills the entrypoint (exit 127 with a green build).
 *   - Platform env (PORT, NODE_ENV) is prepended ahead of user env.
 *   - Dropped keys are RETURNED so callers can log them — silently ignoring an
 *     operator's key is how you end up debugging an unexplained 127.
 */

const RUNTIME_EXCLUDES = new Set(['PATH']);

function splitRuntimeEnv(envVars) {
  const entries = [];
  const dropped = [];
  for (const [k, v] of Object.entries(envVars || {})) {
    if (RUNTIME_EXCLUDES.has(k)) dropped.push(k);
    else entries.push([k, v]);
  }
  return { entries, dropped };
}

/**
 * Build the env map for a container.
 * @param {object} p
 * @param {object} p.platformEnv  platform-injected vars (PORT, NODE_ENV, service URLs…)
 * @param {object} p.userEnv       the app's env_vars (JSONB from hosting_apps)
 * @param {number} p.port          the app's port (PORT is always injected)
 * @param {object} p.extra         additional computed vars (DATABASE_URL etc.) — win over userEnv
 */
function buildEnv({ platformEnv = {}, userEnv = {}, port, extra = {} }) {
  const { entries, dropped } = splitRuntimeEnv(userEnv);
  const map = {};
  // order matters: docker resolves repeated keys last-wins, so strongest last
  for (const [k, v] of entries) map[k] = String(v);
  for (const [k, v] of Object.entries(extra || {})) map[k] = String(v);
  for (const [k, v] of Object.entries(platformEnv || {})) map[k] = String(v);
  if (port) map.PORT = String(port);
  map.NODE_ENV = map.NODE_ENV || 'production';
  if (dropped.length) {
    // caller should log this — we keep it visible
    require('../../utils/logger').log.info('[envBuilder] dropped user env keys', { dropped });
  }
  return { env: map, dropped };
}

module.exports = { buildEnv, splitRuntimeEnv, RUNTIME_EXCLUDES };
