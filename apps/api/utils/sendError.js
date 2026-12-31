/**
 * sendError: the one way a route answers an error. The client never gets internal text (SQL, paths, provider
 * messages). The detail is logged on the server with where it happened.
 *  - invalid UUID text (Postgres 22P02): 404, the id is simply not one of ours
 *  - an error raised on purpose with a status below 500 (e.status): that status and its message
 *  - anything else: 500 with a plain line
 */
const { log } = require('./logger');

function sendError(res, e, where) {
  if (e && e.code === '22P02') return res.status(404).json({ error: 'Not found' });
  if (e && e.status && e.status >= 400 && e.status < 500) return res.status(e.status).json({ error: e.message });
  log.error(`[${where}] ${e && e.message}`, { code: e && e.code, stack: e && e.stack });
  return res.status(500).json({ error: 'Something went wrong on our side. Try again; if it keeps happening, contact support.' });
}

module.exports = { sendError };
