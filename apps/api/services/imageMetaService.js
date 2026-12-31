/**
 * imageMetaService — read a Docker image's declared ports + CPU architectures straight from its
 * registry (no pull, no SSH). Used so we expose the port the image ACTUALLY listens on instead of
 * guessing 3000 (the #1 cause of 502 Bad Gateway on Docker deploys), and to fail fast with a clear
 * message when an image has no ARM64 build (our hosts are ARM).
 *
 * Works with any registry that speaks the standard /v2 API + bearer-token challenge:
 * Docker Hub, ghcr.io, quay.io, gcr.io, ... Public images only. Best-effort: returns null on any
 * failure — callers must treat the result as a hint, never a requirement.
 */
const TIMEOUT_MS = 8000;
const ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

// Ports that are almost never "the web port" — deprioritised when an image exposes several.
const NON_WEB = new Set([22, 443, 8443, 5432, 3306, 6379, 27017, 9100, 9090]);
const WEB_PRIORITY = [80, 8080, 3000, 5000, 8000, 8081, 4000, 8888, 9000, 4200, 7860];

function parseImage(image, tag) {
  let ref = String(image || '').trim().replace(/^https?:\/\//, '');
  let t = tag || 'latest';
  const at = ref.indexOf('@');
  if (at > -1) { t = ref.slice(at + 1); ref = ref.slice(0, at); }
  else {
    const slash = ref.lastIndexOf('/');
    const colon = ref.lastIndexOf(':');
    if (colon > slash) { t = ref.slice(colon + 1); ref = ref.slice(0, colon); }
  }
  const parts = ref.split('/');
  let registry = 'docker.io';
  if (parts.length > 1 && (parts[0].includes('.') || parts[0].includes(':') || parts[0] === 'localhost')) registry = parts.shift();
  let repo = parts.join('/');
  if (registry === 'docker.io' && !repo.includes('/')) repo = `library/${repo}`;
  const host = registry === 'docker.io' ? 'registry-1.docker.io' : registry;
  return { registry, host, repo, tag: t };
}

async function getJson(url, headers, attempt = 0) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    return await res.json();
  } catch (e) {
    // One retry for transient network errors (registry edges occasionally time out); never for 4xx.
    if (attempt < 1 && !e.status) return getJson(url, headers, attempt + 1);
    throw e;
  }
}

async function getToken(host, repo, challenge) {
  const m = /realm="([^"]+)"/.exec(challenge || '');
  if (!m) return null;
  const service = /service="([^"]+)"/.exec(challenge)?.[1];
  const u = new URL(m[1]);
  if (service) u.searchParams.set('service', service);
  u.searchParams.set('scope', `repository:${repo}:pull`);
  const j = await getJson(u.toString(), {});
  return j.token || j.access_token || null;
}

/** @returns {{ exposedPorts:number[], suggestedPort:number|null, arm64:boolean|null, platforms:string[] } | null} */
async function inspectImage(image, tag) {
  try {
    const { host, repo, tag: t } = parseImage(image, tag);
    // 1) discover auth requirement
    let token = null;
    const ping = await fetch(`https://${host}/v2/`, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => fetch(`https://${host}/v2/`, { signal: AbortSignal.timeout(TIMEOUT_MS) }));
    if (ping.status === 401) token = await getToken(host, repo, ping.headers.get('www-authenticate'));
    const auth = token ? { Authorization: `Bearer ${token}` } : {};

    // 2) manifest (maybe an index → pick the arm64 child)
    let manifest = await getJson(`https://${host}/v2/${repo}/manifests/${t}`, { ...auth, Accept: ACCEPT });
    let platforms = [];
    let arm64 = null;
    if (Array.isArray(manifest.manifests)) {
      const real = manifest.manifests.filter(m => m.platform && m.platform.os === 'linux');
      platforms = [...new Set(real.map(m => `${m.platform.os}/${m.platform.architecture}`))];
      const arm = real.find(m => m.platform.architecture === 'arm64');
      arm64 = !!arm;
      const pick = arm || real.find(m => m.platform.architecture === 'amd64') || real[0];
      if (!pick) return { exposedPorts: [], suggestedPort: null, arm64, platforms };
      manifest = await getJson(`https://${host}/v2/${repo}/manifests/${pick.digest}`, { ...auth, Accept: ACCEPT });
    }
    // 3) config blob → ExposedPorts
    const cfgDigest = manifest.config && manifest.config.digest;
    let exposed = [];
    if (cfgDigest) {
      const cfg = await getJson(`https://${host}/v2/${repo}/blobs/${cfgDigest}`, auth);
      exposed = Object.keys((cfg.config && cfg.config.ExposedPorts) || {})
        .filter(k => /\/tcp$/.test(k) || !k.includes('/')).map(k => parseInt(k, 10)).filter(Boolean);
      if (arm64 === null && cfg.architecture) { arm64 = cfg.architecture === 'arm64'; platforms = [`linux/${cfg.architecture}`]; }
    }
    return { exposedPorts: exposed, suggestedPort: choosePort(exposed), arm64, platforms };
  } catch (e) {
    return null; // best-effort
  }
}

/** Pick the most likely web port from an image's EXPOSE list. */
function choosePort(ports) {
  if (!ports || !ports.length) return null;
  const web = ports.filter(p => !NON_WEB.has(p));
  const pool = web.length ? web : ports;
  for (const p of WEB_PRIORITY) if (pool.includes(p)) return p;
  return [...pool].sort((a, b) => a - b)[0];
}

/**
 * Can the platform pull this image at all? Docker Hub answers 401 for a missing repository and for a private one
 * alike, so the honest answer is "not found or private". Returns: "ok" | "not_found_or_private" | "unknown".
 */
async function probeAccess(image, tag) {
  try {
    const { host, repo, tag: t } = parseImage(image, tag);
    const ping = await fetch(`https://${host}/v2/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    let auth = {};
    if (ping.status === 401) {
      const token = await getToken(host, repo, ping.headers.get("www-authenticate"));
      if (token) auth = { Authorization: `Bearer ${token}` };
    }
    const res = await fetch(`https://${host}/v2/${repo}/manifests/${t}`, { headers: { ...auth, Accept: ACCEPT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.ok) return "ok";
    if (res.status === 401 || res.status === 404) return "not_found_or_private";
    return "unknown";
  } catch { return "unknown"; }
}

module.exports = { inspectImage, parseImage, choosePort, probeAccess };
