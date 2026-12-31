/**
 * requireSecret — the single source of runtime secrets. NEVER a fallback literal.
 *
 * A fallback secret ('genofx-secret') in 8 call sites meant any misconfigured
 * environment silently minted tokens verifiable by anyone holding the public
 * repo — and auditors can't tell whether prod is affected. Centralizing turns
 * misconfiguration into a loud boot failure instead of a quiet auth bypass.
 *
 * Usage:
 *   const { getAuthJwtSecret, getBuildCallbackSecret } = require('../utils/requireSecret');
 *   const secret = getAuthJwtSecret();           // throws if unset
 */

function _require(envVar, what) {
  const v = process.env[envVar];
  if (!v) throw new Error(`Missing required secret ${envVar} (${what}). Set it in the environment — no fallback exists by design.`);
  return v;
}

function getAuthJwtSecret() {
  return process.env.AUTH_JWT_SECRET || _require('SESSION_SECRET', 'auth JWT signing') ;
}

function getBuildCallbackSecret() {
  return _require('BUILD_CALLBACK_SECRET', 'Fargate build callback');
}

module.exports = { getAuthJwtSecret, getBuildCallbackSecret };
