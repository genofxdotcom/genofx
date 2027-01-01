/**
 * What a deployment says about itself: the commit it built, the message and author, and who or what started it.
 * Pages, Functions and Hosting all record this, so the dashboard can show a commit and a "deployed by" line
 * instead of file counts.
 */
const db = require('../config/db');

let ready = null;
const ensure = () => (ready ||= Promise.all([
  db.query(`ALTER TABLE IF EXISTS site_deployments ADD COLUMN IF NOT EXISTS commit_sha TEXT, ADD COLUMN IF NOT EXISTS commit_message TEXT, ADD COLUMN IF NOT EXISTS commit_author TEXT, ADD COLUMN IF NOT EXISTS trigger_type TEXT, ADD COLUMN IF NOT EXISTS deployed_by TEXT`),
  db.query(`ALTER TABLE IF EXISTS hosting_deployments ADD COLUMN IF NOT EXISTS commit_sha TEXT, ADD COLUMN IF NOT EXISTS commit_message TEXT, ADD COLUMN IF NOT EXISTS commit_author TEXT, ADD COLUMN IF NOT EXISTS deployed_by TEXT`),
  db.query(`ALTER TABLE IF EXISTS builds ADD COLUMN IF NOT EXISTS commit_message TEXT, ADD COLUMN IF NOT EXISTS commit_author TEXT, ADD COLUMN IF NOT EXISTS deployed_by TEXT`),
]).catch(() => {}));

const clip = (s, n) => (s == null ? null : String(s).split('\n')[0].slice(0, n));

/** Record the commit and the trigger on one deployment row. Never throws: a label must not break a deploy. */
async function record(table, id, { sha, message, author, trigger }) {
  await ensure();
  const by = trigger === 'git-push' ? `Push by ${author || 'GitHub'}` : 'Manual deploy';
  await db.query(
    `UPDATE ${table} SET commit_sha=$2, commit_message=$3, commit_author=$4, deployed_by=$5 WHERE id=$1`,
    [id, sha || null, clip(message, 200), author || null, by]).catch(() => {});
}

module.exports = { record, ensure, clip };
