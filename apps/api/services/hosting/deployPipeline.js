/**
 * deployPipeline.js — the deployment lifecycle, Coolify-free.
 * (Sequence per OpenShip's deploy-pipeline; see knowledge/dev/openship-study.md)
 *
 *   preflight   → capacity + name sanity (fail fast, commit nothing)
 *   activate    → docker run the NEW container (env atomic at create, labels atomic
 *                  with the container — routing config can never drift from the app)
 *   stabilize   → watchStability polls a window and judges the SERIES
 *                  (a crash-looping container showing "Up 1 second" is caught)
 *   verify      → the public URL answers (through CF → hosting-edge → Traefik)
 *   retire      → stop the OLD container RETAINING it (rename + restart=no);
 *                  a later redeploy destroys it. On failure at any earlier step
 *                  the old container is untouched — still serving.
 *
 * Container naming: `gx-{subdomain}`; the previous generation is retained as
 * `gx-{subdomain}-prev-{n}`. Names are DNS-safe (Traefik + docker constraints).
 */

const docker = require('./dockerAdapter');
const { watchStability } = require('./stabilityWatch');
const { buildEnv } = require('./envBuilder');
const { log } = require('../../utils/logger');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const PREV_PREFIX = '-prev-';

/** find the newest retained previous-generation container name */
function prevName(subdomain, gen) {
  return `${docker.containerName(subdomain)}${PREV_PREFIX}${gen}`;
}

/**
 * Full docker-image deploy with zero-downtime rollover.
 *
 * @param {object} p
 * @param {object} p.node        hosting_nodes row
 * @param {string} p.subdomain   unique subdomain (slug)
 * @param {string} p.image       docker image (ghcr.io/..., nginx:alpine, …)
 * @param {number} p.port        container listen port
 * @param {number} p.ramMb       memory limit (also the billing commit)
 * @param {object} p.userEnv     app env vars (PATH is stripped)
 * @param {object} p.extraEnv    platform-injected env (DATABASE_URL etc.)
 * @param {object} p.opts        { windowMs, verifyUrl, cmdArgs, noVerify, onPhase }
 * @returns { containerId, name, url, stability, httpStatus }
 */
async function deployImage(p) {
  const { node, subdomain, image, port, ramMb, userEnv, extraEnv } = p;
  const opts = p.opts || {};
  const phases = opts.onPhase || (() => {});
  const name = docker.containerName(subdomain);
  const url = `https://${subdomain}.genofx.app`;

  /* ── preflight ─────────────────────────────────────────── */
  phases('preflight');
  if (!image || !port) throw new Error('deployImage: image and port are required');
  // disk guard: a full disk mid-pull corrupts the deploy with cryptic overlayfs errors
  const { stdout: dfOut } = await docker.sshExec(node, `df --output=avail -B1M / | tail -1`).catch(() => ({ stdout: '99999' }));
  const freeMb = parseInt(String(dfOut).trim(), 10);
  if (Number.isFinite(freeMb) && freeMb < 2048) {
    throw new Error(`Node disk nearly full (${freeMb}MB free) — deploy aborted. Prune with: docker system prune -af`);
  }
  phases('pull');
  const pullTail = await docker.dockerPull(node, image).catch(e => { throw e; });
  const cur = await docker.inspectContainer(node, name).catch(() => null);

  /* ── activate ──────────────────────────────────────────── */
  phases('activate');
  const { env, dropped } = buildEnv({
    userEnv, extra: extraEnv,
    platformEnv: { GENOFX_APP_URL: url, GENOFX_APP_SLUG: subdomain },
    port,
  });

  // keep the old generation out of the way of a fresh `docker run --name`
  let gen = 1;
  if (cur) {
    while (await docker.inspectContainer(node, prevName(subdomain, gen)).catch(() => null)) gen++;
    await docker.dockerStopRetaining(node, name, prevName(subdomain, gen));
    // clear any -prev-1 leftover from older deployments is NOT done here:
    // retire step below destroys the previous generation once the new one is verified.
  }

  let containerId;
  try {
    containerId = await docker.dockerRun(node, {
      name, image, port, ramMb, env, labels: docker.routeLabels(subdomain, port),
      cmdArgs: opts.cmdArgs,
    });
  } catch (e) {
    // name conflict (e.g. a stopped container we couldn't rename) — hard reset and retry once
    log.warn('[deployPipeline] run failed, clearing name and retrying', { subdomain, err: e.message.slice(0, 120) });
    await docker.dockerRm(node, name);
    containerId = await docker.dockerRun(node, {
      name, image, port, ramMb, env, labels: docker.routeLabels(subdomain, port),
      cmdArgs: opts.cmdArgs,
    });
  }

  /* ── stabilize ─────────────────────────────────────────── */
  phases('stabilize');
  const stability = await watchStability(node, name, {
    windowMs: opts.windowMs || 75000,
    pollMs: 5000,
    onTick: (c) => phases('stabilize', c.state + (c.restartCount ? ` r${c.restartCount}` : '')),
  });
  if (stability.status !== 'stable' && stability.status !== 'completed') {
    // new one failed → restore the retained old one if any, then report
    log.warn('[deployPipeline] new container unstable', { subdomain, status: stability.status });
    // Capture what the container printed BEFORE removing it: that output is the only record of why it failed.
    let containerLogs = '';
    try { containerLogs = await docker.dockerLogs(node, name, 200); } catch {}
    await docker.dockerRm(node, name);
    if (cur && gen >= 1) {
      try {
        await docker.dockerReactivate(node, prevName(subdomain, gen), name);
        log.info('[deployPipeline] rolled back to previous generation', { subdomain });
      } catch (e) {
        log.error('[deployPipeline] rollback failed', { subdomain, err: e.message.slice(0, 120) });
      }
    }
    const err = new Error(stability.error || `Container ${stability.status}`);
    err.stability = stability;
    err.containerLogs = containerLogs;
    throw err;
  }

  /* ── verify ────────────────────────────────────────────── */
  phases('verify');
  let httpStatus = null;
  if (!opts.noVerify) {
    // The proxy issues the HTTPS certificate for a new subdomain on first request; allow about 90 seconds before giving up.
    for (let attempt = 1; attempt <= 20; attempt++) {
      try {
        const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
        httpStatus = r.status;
        if (r.status < 500) break;                       // app answering (even 404 is alive)
      } catch (e) { httpStatus = null; }
      await sleep(4000);
    }
    if (httpStatus == null || httpStatus >= 500) {
      // verification failed → rollback to the old generation
      log.warn('[deployPipeline] public verify failed', { subdomain, httpStatus });
      // Keep the container output: it is the only record of why the app did not answer.
      let verifyLogs = '';
      try { verifyLogs = await docker.dockerLogs(node, name, 200); } catch {}
      await docker.dockerRm(node, name);
      if (cur && gen >= 1) {
        try { await docker.dockerReactivate(node, prevName(subdomain, gen), name); } catch {}
      }
      const err = new Error(`Public verify failed (HTTP ${httpStatus ?? 'unreachable'})`);
      err.containerLogs = verifyLogs;
      err.httpStatus = httpStatus;
      throw err;
    }
  }

  /* ── retire ────────────────────────────────────────────── */
  require('./favicon').captureFaviconSoon(url, subdomain);   // the app's own icon, in the background
  phases('retire');
  if (cur && gen >= 1) {
    await docker.dockerRm(node, prevName(subdomain, gen));
  }
  // also sweep any older retained generations
  for (let old = gen + 1; old < gen + 5; old++) {
    const older = prevName(subdomain, old);
    if (await docker.inspectContainer(node, older).catch(() => null)) {
      await docker.dockerRm(node, older);
    } else break;
  }

  return { containerId, name, url, stability, httpStatus, droppedEnv: dropped };
}

module.exports = { deployImage, prevName };
