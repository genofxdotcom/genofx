/**
 * Changelog Service (Legacy)
 *
 * Cron-based changelog generation has been removed.
 * Changelog notifications are now triggered by Directus Flows
 * via POST /api/email/changelog-notify endpoint.
 *
 * This file is kept for backward compatibility only.
 */

// No-op: cron jobs removed — Directus Flow triggers notifications now
function startCronJobs() {
  console.log('[ChangelogService] Cron jobs disabled — Directus Flow handles changelog notifications');
}

module.exports = {
  startCronJobs,
};
