/**
 * Serialises item creation per account. The limit check (count) and the insert must not interleave: two parallel
 * creates at 9 of 10 both counted 9 and both inserted. The lock is a Postgres session lock on a dedicated connection,
 * held from the start of the request until its response finishes. Other creates of the same account wait.
 */
const db = require('../config/db');

function lockCreates(req, res, next) {
  const key = 'create:' + String(req.user?.sub || req.user?.id || 'anon');
  db.pool.connect().then(async (client) => {
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      client.query('SELECT pg_advisory_unlock(hashtext($1))', [key]).catch(() => {}).finally(() => client.release());
    };
    res.once('finish', release);
    res.once('close', release);
    try {
      await client.query('SELECT pg_advisory_lock(hashtext($1))', [key]);
      next();
    } catch (e) {
      release();
      next(e);
    }
  }).catch(next);
}

module.exports = { lockCreates };
