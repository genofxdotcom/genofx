const { sendMail, renderDarkTemplate } = require('./mailer');
const db = require('../config/db');
const { log } = require('../utils/logger');

/**
 * IAM Email Notification Service
 * Sends emails for IAM events (user invitation, permission changes, role updates, access revoked)
 */

class IamEmailNotificationService {
  /**
   * Send user invitation email
   */
  async sendUserInvitation(email, role, pages, invitedBy) {
    try {
      const appName = process.env.APP_NAME || 'GenofX';
      const cmsUrl = process.env.CMS_URL || 'https://cms-corp.genofx.com';
      const inviteLink = `${cmsUrl}/activate`;

      const html = renderDarkTemplate({
        title: 'You\'ve been invited to GenofX CMS',
        body: `You've been invited to join GenofX CMS as a <strong>${role}</strong>. Click the button below to activate your account and get started.`,
        ctaText: 'Activate Account',
        ctaUrl: inviteLink,
      });

      await sendMail({
        to: email,
        subject: `Invitation to GenofX CMS - ${role} Role`,
        html,
        text: `You've been invited to join GenofX CMS as a ${role}. Visit ${inviteLink} to activate your account.`,
      });

      // Log the notification
      await this.logNotification(email, 'user_invitation', { role, pages, invitedBy });
      log.info('[IAM] User invitation email sent', { email, role });
    } catch (error) {
      log.error('[IAM] Failed to send user invitation email', { email, error: error.message });
      throw error;
    }
  }

  /**
   * Send permission changes email
   */
  async sendPermissionChanges(email, oldPages, newPages) {
    try {
      const addedPages = newPages.filter(p => !oldPages.includes(p));
      const removedPages = oldPages.filter(p => !newPages.includes(p));

      let body = 'Your CMS permissions have been updated:\n\n';
      if (addedPages.length > 0) {
        body += `<strong>Added Access:</strong> ${addedPages.join(', ')}\n\n`;
      }
      if (removedPages.length > 0) {
        body += `<strong>Removed Access:</strong> ${removedPages.join(', ')}\n\n`;
      }

      const html = renderDarkTemplate({
        title: 'Your CMS Permissions Have Changed',
        body,
      });

      await sendMail({
        to: email,
        subject: 'GenofX CMS - Permissions Updated',
        html,
        text: body,
      });

      // Log the notification
      await this.logNotification(email, 'permission_changes', { addedPages, removedPages });
      log.info('[IAM] Permission changes email sent', { email, addedPages, removedPages });
    } catch (error) {
      log.error('[IAM] Failed to send permission changes email', { email, error: error.message });
      throw error;
    }
  }

  /**
   * Send role update email
   */
  async sendRoleUpdate(email, oldRole, newRole) {
    try {
      const html = renderDarkTemplate({
        title: 'Your CMS Role Has Been Updated',
        body: `Your role in GenofX CMS has been changed from <strong>${oldRole}</strong> to <strong>${newRole}</strong>.`,
      });

      await sendMail({
        to: email,
        subject: `GenofX CMS - Role Updated to ${newRole}`,
        html,
        text: `Your role in GenofX CMS has been changed from ${oldRole} to ${newRole}.`,
      });

      // Log the notification
      await this.logNotification(email, 'role_update', { oldRole, newRole });
      log.info('[IAM] Role update email sent', { email, oldRole, newRole });
    } catch (error) {
      log.error('[IAM] Failed to send role update email', { email, error: error.message });
      throw error;
    }
  }

  /**
   * Send access revoked email
   */
  async sendAccessRevoked(email, reason = 'Your access has been revoked') {
    try {
      const html = renderDarkTemplate({
        title: 'Your CMS Access Has Been Revoked',
        body: reason,
      });

      await sendMail({
        to: email,
        subject: 'GenofX CMS - Access Revoked',
        html,
        text: reason,
      });

      // Log the notification
      await this.logNotification(email, 'access_revoked', { reason });
      log.info('[IAM] Access revoked email sent', { email });
    } catch (error) {
      log.error('[IAM] Failed to send access revoked email', { email, error: error.message });
      throw error;
    }
  }

  /**
   * Log notification to database
   */
  async logNotification(email, type, metadata = {}) {
    try {
      await db.query(
        `INSERT INTO iam_email_notification_logs (email, notification_type, metadata, sent_at)
         VALUES ($1, $2, $3, NOW())`,
        [email, type, JSON.stringify(metadata)]
      );
    } catch (error) {
      log.error('[IAM] Failed to log notification', { email, type, error: error.message });
      // Don't throw - logging failure shouldn't block email sending
    }
  }

  /**
   * Get notification history for an email
   */
  async getNotificationHistory(email, limit = 50) {
    try {
      const result = await db.query(
        `SELECT * FROM iam_email_notification_logs
         WHERE email = $1
         ORDER BY sent_at DESC
         LIMIT $2`,
        [email, limit]
      );
      return result.rows;
    } catch (error) {
      log.error('[IAM] Failed to get notification history', { email, error: error.message });
      return [];
    }
  }

  /**
   * Initialize database tables
   */
  async initializeTables() {
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS iam_email_notification_logs (
          id SERIAL PRIMARY KEY,
          email TEXT NOT NULL,
          notification_type TEXT NOT NULL,
          metadata JSONB DEFAULT '{}',
          sent_at TIMESTAMPTZ DEFAULT NOW(),
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        
        CREATE INDEX IF NOT EXISTS idx_iam_email_notification_logs_email 
          ON iam_email_notification_logs(email);
        CREATE INDEX IF NOT EXISTS idx_iam_email_notification_logs_type 
          ON iam_email_notification_logs(notification_type);
        CREATE INDEX IF NOT EXISTS idx_iam_email_notification_logs_sent_at 
          ON iam_email_notification_logs(sent_at DESC);
      `);
      log.info('[IAM] Email notification tables initialized');
    } catch (error) {
      log.error('[IAM] Failed to initialize tables', { error: error.message });
    }
  }
}

// Initialize tables on module load
const service = new IamEmailNotificationService();
service.initializeTables().catch(err => log.error('[IAM] Table initialization error', { error: err.message }));

module.exports = service;
