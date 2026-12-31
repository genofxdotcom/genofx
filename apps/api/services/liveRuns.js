/**
 * liveRuns - the agent keeps working when the user leaves, and the user can come back to it.
 *
 * A build runs on the server, independent of the browser tab. Every SSE chunk the run produces is buffered here
 * (per project), so a client that reconnects - after closing the tab, navigating away, or a network drop - gets the
 * whole run replayed and then the live tail (GET /api/ai/chat/:projectId/live).
 * Single process (PM2 fork, 1 instance), so memory is the right store. Finished runs are kept 10 min, then dropped
 * (by then the turn is persisted in ai_messages).
 */
'use strict';
const runs = new Map();                 // projectId -> run
const KEEP_MS = 10 * 60_000;
const MAX_BYTES = 3 * 1024 * 1024;

function start(projectId, userId) {
  const run = { projectId, userId: String(userId), startedAt: Date.now(), done: false, endedAt: null, chunks: [], bytes: 0, listeners: new Set() };
  runs.set(projectId, run);
  return run;
}
function push(run, chunk) {
  const s = typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
  if (s.startsWith(': ping')) return;                         // heartbeats are not part of the run
  run.chunks.push(s); run.bytes += s.length;
  while (run.bytes > MAX_BYTES && run.chunks.length > 1) run.bytes -= run.chunks.shift().length;   // keep the tail
  for (const l of run.listeners) { try { l(s); } catch { /* listener gone */ } }
}
function finish(run) {
  if (run.done) return;
  run.done = true; run.endedAt = Date.now();
  for (const l of run.listeners) { try { l(null); } catch { /* gone */ } }
  run.listeners.clear();
  setTimeout(() => { if (runs.get(run.projectId) === run) runs.delete(run.projectId); }, KEEP_MS).unref?.();
}
function get(projectId) { return runs.get(projectId) || null; }

/**
 * Make an Express SSE response "detachable": writes go to the run buffer always, and to the socket only while the
 * client is still connected. The run never notices the client leaving.
 */
function attach(res, projectId, userId) {
  const run = start(projectId, userId);
  const write = res.write.bind(res); const end = res.end.bind(res);
  res.write = (chunk, ...rest) => {
    push(run, chunk);
    if (res.destroyed || res.writableEnded) return true;
    try { return write(chunk, ...rest); } catch { return true; }
  };
  res.end = (...args) => { finish(run); if (res.destroyed || res.writableEnded) return res; try { return end(...args); } catch { return res; } };
  return run;
}

/** Stream a run into a (new) SSE response: replay + live tail. */
function subscribe(run, res) {
  for (const c of run.chunks) res.write(c);
  if (run.done) { res.end(); return; }
  const l = (c) => { if (c === null) { try { res.end(); } catch { /* closed */ } return; } try { res.write(c); } catch { /* closed */ } };
  run.listeners.add(l);
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 15_000);
  res.on('close', () => { run.listeners.delete(l); clearInterval(hb); });
}

module.exports = { attach, subscribe, get, _runs: runs };
