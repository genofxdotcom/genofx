/**
 * Review Service — GenofX App Submission Review
 *
 * Handles approval and rejection of user-submitted apps.
 * Called by internal review webhooks (triggered by Directus Flows).
 *
 * - approveSubmission: moves entry to software_catalog or marketplace_apps, sends approval email
 * - rejectSubmission: updates status to "rejected", stores reviewer_notes, sends rejection email
 */

const db = require('../config/db');
const { log } = require('../utils/logger');
const emailService = require('./emailServiceFactory');

/**
 * Approve a submitted app.
 * Moves the entry to the appropriate catalog table and sends a notification email.
 *
 * @param {number} submissionId - ID from user_submitted_apps
 * @param {object} options
 * @param {string} options.catalogType - 'software' or 'webapp'
 * @param {string} [options.reviewerNotes] - Optional notes from reviewer
 * @returns {Promise<object>} Result with catalogEntry details
 */
async function approveSubmission(submissionId, options = {}) {
  const { catalogType = 'webapp', reviewerNotes = '' } = options;

  // 1. Fetch the submission with submitter details
  const submissionResult = await db.query(
    `SELECT s.*, u.email as submitter_email, COALESCE(u.display_name, u.username, u.email) as submitter_name
     FROM user_submitted_apps s
     JOIN users u ON s.submitter_id = u.id
     WHERE s.id = $1`,
    [submissionId]
  );

  const submission = submissionResult.rows[0];
  if (!submission) {
    throw new Error(`Submission ${submissionId} not found`);
  }

  if (submission.status !== 'pending') {
    throw new Error(`Submission ${submissionId} is already ${submission.status}`);
  }

  // 2. Generate a slug from the app name
  const slug = submission.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 100);

  // 3. Move to the appropriate catalog
  let catalogEntry;

  if (catalogType === 'software') {
    const insertResult = await db.query(
      `INSERT INTO software_catalog (name, slug, docker_image, description, category, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'active', NOW())
       ON CONFLICT (slug) DO UPDATE SET status = 'active', docker_image = $3, description = $4
       RETURNING id, slug`,
      [submission.name, slug, submission.docker_hub_url, submission.description, submission.category || 'tools']
    );
    catalogEntry = insertResult.rows[0];
  } else {
    // Default: webapp → marketplace_apps
    const insertResult = await db.query(
      `INSERT INTO marketplace_apps (name, slug, docker_image, description, category, app_type, review_status, author, created_at)
       VALUES ($1, $2, $3, $4, $5, 'web', 'approved', $6, NOW())
       ON CONFLICT (slug) DO UPDATE SET review_status = 'approved', docker_image = $3, description = $4
       RETURNING id, slug`,
      [submission.name, slug, submission.docker_hub_url, submission.description, submission.category || 'tools', String(submission.submitter_id)]
    );
    catalogEntry = insertResult.rows[0];
  }

  // 4. Update submission status to approved
  await db.query(
    `UPDATE user_submitted_apps
     SET status = 'approved', reviewer_notes = $2, reviewed_at = NOW()
     WHERE id = $1`,
    [submissionId, reviewerNotes]
  );

  // 5. Send approval email (non-blocking)
  if (submission.submitter_email) {
    emailService.sendAppApproval(submission.submitter_email, {
      userName: submission.submitter_name,
      appName: submission.name,
      appSlug: catalogEntry.slug
    }).catch(err => {
      log.error('[ReviewService] Failed to send approval email:', err.message);
    });
  }

  log.info('[ReviewService] Submission approved', {
    submissionId,
    catalogType,
    slug: catalogEntry.slug
  });

  return {
    success: true,
    submissionId,
    catalogType,
    catalogEntry
  };
}

/**
 * Reject a submitted app.
 * Updates the status and stores reviewer notes, sends rejection email.
 *
 * @param {number} submissionId - ID from user_submitted_apps
 * @param {string} notes - Reviewer notes explaining rejection
 * @returns {Promise<object>} Result confirmation
 */
async function rejectSubmission(submissionId, notes = '') {
  // 1. Fetch the submission with submitter details
  const submissionResult = await db.query(
    `SELECT s.*, u.email as submitter_email, COALESCE(u.display_name, u.username, u.email) as submitter_name
     FROM user_submitted_apps s
     JOIN users u ON s.submitter_id = u.id
     WHERE s.id = $1`,
    [submissionId]
  );

  const submission = submissionResult.rows[0];
  if (!submission) {
    throw new Error(`Submission ${submissionId} not found`);
  }

  if (submission.status !== 'pending') {
    throw new Error(`Submission ${submissionId} is already ${submission.status}`);
  }

  // 2. Update submission status to rejected
  await db.query(
    `UPDATE user_submitted_apps
     SET status = 'rejected', reviewer_notes = $2, reviewed_at = NOW()
     WHERE id = $1`,
    [submissionId, notes]
  );

  // 3. Send rejection email (non-blocking)
  if (submission.submitter_email) {
    emailService.sendAppRejection(submission.submitter_email, {
      userName: submission.submitter_name,
      appName: submission.name,
      reviewerNotes: notes || 'No additional notes provided.'
    }).catch(err => {
      log.error('[ReviewService] Failed to send rejection email:', err.message);
    });
  }

  log.info('[ReviewService] Submission rejected', {
    submissionId,
    notes: notes.substring(0, 100)
  });

  return {
    success: true,
    submissionId,
    status: 'rejected'
  };
}

module.exports = {
  approveSubmission,
  rejectSubmission,
};
