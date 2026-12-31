/**
 * stabilityWatch.js — did the workload we just created actually STAY up?
 * (Pattern lifted from OpenShip's post-start stabilization; see knowledge/dev/openship-study.md)
 *
 * Creating a container is not evidence it runs. A missing env var or unbindable
 * port exits within milliseconds — and `restart: always` means `docker ps` shows
 * "Up 1 second" forever while the app is crash-looping. A single point-in-time
 * read lies. So we poll for a WINDOW and judge the SERIES:
 *
 *   crash_loop — restarts kept accumulating while we watched
 *   exited     — down with non-zero exit, nothing will restart it (or restarts rising)
 *   unhealthy  — its own healthcheck block says so
 *   completed  — exited 0 with restart policy that leaves it stopped (one-shot job)
 *   stable     — stayed up the whole window (1-2 early restarts tolerated as "dependency wait")
 *   starting   — window elapsed but still settling (caller may extend once)
 */

const { inspectContainer } = require('./dockerAdapter');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * @param {object} node    hosting_nodes row
 * @param {string} name    container name
 * @param {object} opts    { windowMs=75000, pollMs=5000, alreadyRunningMs=0, onTick }
 * @returns { status, restartCount, exitCode, oomKilled, errorLine, error, samples }
 */
async function watchStability(node, name, opts = {}) {
  const windowMs = opts.windowMs || 75000;
  const pollMs = opts.pollMs || 5000;
  const alreadyRunningMs = opts.alreadyRunningMs || 0;
  const deadline = Date.now() + Math.max(0, windowMs - alreadyRunningMs);

  let first = null, last = null, minRestarts = null, samples = 0;
  let sawUnhealthy = false, sawNonZeroExit = false, sawOOM = false, lastErrorLine = null;

  while (Date.now() < deadline) {
    const c = await inspectContainer(node, name).catch(() => null);
    if (!c) {
      // container vanished entirely
      return { status: 'exited', restartCount: last?.restartCount ?? 0, exitCode: last?.exitCode ?? null,
               oomKilled: false, errorLine: 'container disappeared', error: 'Container was removed while stabilizing', samples };
    }
    samples++;
    if (!first) first = c;
    last = c;
    minRestarts = minRestarts === null ? c.restartCount : Math.min(minRestarts, c.restartCount);
    if (c.health === 'unhealthy') sawUnhealthy = true;
    if (c.state === 'exited' && c.exitCode !== 0 && c.exitCode != null) sawNonZeroExit = true;
    if (c.errorLine) lastErrorLine = c.errorLine;
    // OOMKilled is a moment, not a verdict: a boot-time spike (prisma migrate, next build)
    // OOMs once and the restart policy revives it. Only a container that STAYS dead or
    // keeps restarting is a real OOM failure — judge the series, not one sample.
    if (c.oomKilled && c.state !== 'running') sawOOM = true;

    if (typeof opts.onTick === 'function') opts.onTick(c, samples);

    if (c.state === 'exited') {
      if (c.exitCode === 0 && (c.restartPolicy === 'no' || !c.restartPolicy)) {
        return { status: 'completed', restartCount: c.restartCount, exitCode: 0, oomKilled: false,
                 errorLine: null, error: null, samples };
      }
      // exited non-zero (or a restart policy will revive it) — wait one more poll to
      // see if it comes back; if the deadline lapses with it down, it's exited.
      if (Date.now() + pollMs >= deadline) break;
      await sleep(pollMs);
      continue;
    }

    // running: have we seen it stay up the whole window without a restart bump?
    const restartsDuringWatch = c.restartCount - first.restartCount;
    if (restartsDuringWatch >= 3) {
      return { status: 'crash_loop', restartCount: c.restartCount, exitCode: c.exitCode, oomKilled: false,
               errorLine: lastErrorLine, error: `Crash loop: ${restartsDuringWatch} restarts during stabilization watch`, samples };
    }
    await sleep(pollMs);
  }

  if (!last) return { status: 'exited', restartCount: 0, exitCode: null, oomKilled: false,
                      errorLine: null, error: 'No samples taken', samples };

  if (last.state === 'exited') {
    if (last.exitCode === 0 && (last.restartPolicy === 'no' || !last.restartPolicy)) {
      return { status: 'completed', restartCount: last.restartCount, exitCode: 0, oomKilled: false,
               errorLine: null, error: null, samples };
    }
    return { status: 'exited', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: sawOOM || last.oomKilled,
             errorLine: lastErrorLine, error: (sawOOM || last.oomKilled ? 'OOMKilled — ' : '') + `Container exited with code ${last.exitCode}`, samples };
  }
  // running at window end + a recovered OOM spike = stable with a warning
  if (sawOOM || last.oomKilled) {
    return { status: 'stable', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: true,
             errorLine: lastErrorLine, error: null, warning: 'OOMKilled during boot (memory spike), recovered', samples };
  }
  if (sawUnhealthy && last.health === 'unhealthy') {
    return { status: 'unhealthy', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: false,
             errorLine: lastErrorLine, error: 'Container healthcheck reports unhealthy', samples };
  }
  if (sawNonZeroExit && last.state !== 'running') {
    return { status: 'crash_loop', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: false,
             errorLine: lastErrorLine, error: 'Container keeps exiting non-zero', samples };
  }
  const restartsDuringWatch = last.restartCount - first.restartCount;
  if (restartsDuringWatch > 0 && Date.now() >= deadline && last.state === 'running') {
    // 1-2 restarts then running: warn but stable (dependency wait pattern)
    return { status: 'stable', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: false,
             errorLine: lastErrorLine, error: null, warning: `${restartsDuringWatch} restart(s) during watch (dependency wait?)`, samples };
  }
  return { status: 'stable', restartCount: last.restartCount, exitCode: last.exitCode, oomKilled: false,
           errorLine: lastErrorLine, error: null, samples };
}

module.exports = { watchStability };
