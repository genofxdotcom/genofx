/**
 * IAM Service - Workspace Member Management
 * 
 * Handles workspace collaboration: listing members, inviting users,
 * accepting/rejecting invitations, removing members, changing roles,
 * and managing session access.
 * 
 * Role hierarchy: owner > admin > member
 * Valid roles: 'owner', 'admin', 'member'
 * 
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8
 */

const db = require('../config/db');
const { log } = require('../utils/logger');
const notificationService = require('./notificationService');

const VALID_ROLES = ['owner', 'admin', 'member'];

/**
 * Validate that a role string is one of the allowed values.
 * @param {string} role
 * @returns {boolean}
 */
function isValidRole(role) {
  return VALID_ROLES.includes(role);
}

/**
 * List all members of a workspace with their roles.
 * @param {number|string} workspaceId
 * @returns {Array} List of members with user info and roles
 */
async function listMembers(workspaceId) {
  if (!workspaceId) throw new Error('workspaceId is required');

  try {
    const result = await db.query(
      `SELECT wm.user_id, wm.role, wm.session_access, wm.joined_at,
              u.username, u.email, u.avatar_url, u.display_name
       FROM workspace_members wm
       INNER JOIN users u ON u.id = wm.user_id
       WHERE wm.workspace_id = $1
       ORDER BY 
         CASE wm.role 
           WHEN 'owner' THEN 1 
           WHEN 'admin' THEN 2 
           WHEN 'member' THEN 3 
         END,
         wm.joined_at ASC`,
      [workspaceId]
    );

    return result.rows.map(row => ({
      userId: row.user_id,
      username: row.username,
      email: row.email,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      role: row.role,
      sessionAccess: row.session_access || false,
      joinedAt: row.joined_at
    }));
  } catch (error) {
    log.error('[IAM] Failed to list members', { workspaceId, error: error.message });
    throw error;
  }
}

/**
 * Invite a user to a workspace.
 * @param {number|string} workspaceId
 * @param {string} username - Username of the user to invite
 * @param {string} role - Role to assign ('admin' or 'member')
 * @param {string} message - Optional invitation message
 * @param {number|string} invitedBy - User ID of the inviter
 * @returns {Object} Created invitation
 */
async function inviteUser(workspaceId, username, role, message, invitedBy) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!username) throw new Error('username is required');
  if (!invitedBy) throw new Error('invitedBy is required');

  // Validate role - cannot invite as owner
  if (!isValidRole(role) || role === 'owner') {
    throw new Error(`Invalid role: ${role}. Must be 'admin' or 'member'.`);
  }

  try {
    // Look up the user by username
    const userResult = await db.query(
      `SELECT id, username, email FROM users WHERE username = $1`,
      [username]
    );

    if (userResult.rows.length === 0) {
      throw new Error(`User '${username}' not found`);
    }

    const invitedUser = userResult.rows[0];

    // Check if user is already a member
    const existingMember = await db.query(
      `SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, invitedUser.id]
    );

    if (existingMember.rows.length > 0) {
      throw new Error(`User '${username}' is already a member of this workspace`);
    }

    // Check if there's already a pending invitation
    const existingInvitation = await db.query(
      `SELECT id FROM workspace_invitations 
       WHERE workspace_id = $1 AND invited_user_id = $2 AND status = 'pending'`,
      [workspaceId, invitedUser.id]
    );

    if (existingInvitation.rows.length > 0) {
      throw new Error(`User '${username}' already has a pending invitation`);
    }

    // Get workspace info for notification
    const wsResult = await db.query(
      `SELECT name FROM workspaces WHERE id = $1`,
      [workspaceId]
    );
    const workspaceName = wsResult.rows[0]?.name || 'Unknown Workspace';

    // Get inviter info
    const inviterResult = await db.query(
      `SELECT username, display_name FROM users WHERE id = $1`,
      [invitedBy]
    );
    const inviterName = inviterResult.rows[0]?.display_name || inviterResult.rows[0]?.username || 'Unknown';

    // Create the invitation
    const invitationResult = await db.query(
      `INSERT INTO workspace_invitations 
       (workspace_id, invited_user_id, invited_username, invited_email, role, status, invited_by, message)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7)
       RETURNING *`,
      [workspaceId, invitedUser.id, username, invitedUser.email, role, invitedBy, message || null]
    );

    const invitation = invitationResult.rows[0];

    // Send in-app notification to the invited user
    try {
      await notificationService.createWorkspaceInvitationNotification(invitedUser.id, {
        id: invitation.id,
        workspace_id: workspaceId,
        workspace_name: workspaceName,
        invited_by: invitedBy,
        invited_by_name: inviterName
      });
    } catch (notifError) {
      log.warn('[IAM] Failed to send invitation notification (non-fatal)', {
        error: notifError.message
      });
    }

    log.info('[IAM] Invitation created', {
      workspaceId,
      invitedUser: username,
      role,
      invitedBy
    });

    return {
      invitationId: invitation.id,
      workspaceId,
      invitedUser: username,
      role,
      status: 'pending',
      message: message || null,
      createdAt: invitation.created_at
    };
  } catch (error) {
    log.error('[IAM] Failed to invite user', {
      workspaceId, username, role, error: error.message
    });
    throw error;
  }
}

/**
 * Accept a workspace invitation.
 * Adds the user as a member with the invited role and marks the invitation as accepted.
 * @param {string} invitationId - UUID of the invitation
 * @param {number|string} userId - User ID accepting the invitation
 * @returns {Object} Result with member info
 */
async function acceptInvitation(invitationId, userId) {
  if (!invitationId) throw new Error('invitationId is required');
  if (!userId) throw new Error('userId is required');

  try {
    // Get the invitation
    const invResult = await db.query(
      `SELECT wi.*, w.name as workspace_name
       FROM workspace_invitations wi
       INNER JOIN workspaces w ON w.id = wi.workspace_id
       WHERE wi.id = $1 AND wi.status = 'pending'`,
      [invitationId]
    );

    if (invResult.rows.length === 0) {
      throw new Error('Invitation not found or already responded to');
    }

    const invitation = invResult.rows[0];

    // Verify the user is the invited user
    if (String(invitation.invited_user_id) !== String(userId)) {
      throw new Error('You are not authorized to accept this invitation');
    }

    // Check if invitation has expired
    if (invitation.expires_at && new Date(invitation.expires_at) < new Date()) {
      await db.query(
        `UPDATE workspace_invitations SET status = 'expired', responded_at = NOW() WHERE id = $1`,
        [invitationId]
      );
      throw new Error('This invitation has expired');
    }

    // Add user as workspace member with the invited role
    await db.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, session_access, joined_at)
       VALUES ($1, $2, $3, false, NOW())
       ON CONFLICT (workspace_id, user_id) DO NOTHING`,
      [invitation.workspace_id, userId, invitation.role]
    );

    // Mark invitation as accepted
    await db.query(
      `UPDATE workspace_invitations SET status = 'accepted', responded_at = NOW() WHERE id = $1`,
      [invitationId]
    );

    // Notify the workspace owner
    try {
      const ownerResult = await db.query(
        `SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND role = 'owner' LIMIT 1`,
        [invitation.workspace_id]
      );

      if (ownerResult.rows.length > 0) {
        const userResult = await db.query(
          `SELECT username, display_name FROM users WHERE id = $1`,
          [userId]
        );
        const userName = userResult.rows[0]?.display_name || userResult.rows[0]?.username || 'Unknown';

        await notificationService.createInvitationResponseNotification(ownerResult.rows[0].user_id, {
          workspace_id: invitation.workspace_id,
          workspace_name: invitation.workspace_name,
          user_name: userName,
          status: 'accepted'
        });
      }
    } catch (notifError) {
      log.warn('[IAM] Failed to notify owner of acceptance (non-fatal)', {
        error: notifError.message
      });
    }

    log.info('[IAM] Invitation accepted', {
      invitationId,
      workspaceId: invitation.workspace_id,
      userId,
      role: invitation.role
    });

    return {
      workspaceId: invitation.workspace_id,
      workspaceName: invitation.workspace_name,
      role: invitation.role,
      status: 'accepted'
    };
  } catch (error) {
    log.error('[IAM] Failed to accept invitation', {
      invitationId, userId, error: error.message
    });
    throw error;
  }
}

/**
 * Reject a workspace invitation.
 * Marks the invitation as rejected and notifies the owner.
 * @param {string} invitationId - UUID of the invitation
 * @param {number|string} userId - User ID rejecting the invitation
 * @returns {Object} Result
 */
async function rejectInvitation(invitationId, userId) {
  if (!invitationId) throw new Error('invitationId is required');
  if (!userId) throw new Error('userId is required');

  try {
    // Get the invitation
    const invResult = await db.query(
      `SELECT wi.*, w.name as workspace_name
       FROM workspace_invitations wi
       INNER JOIN workspaces w ON w.id = wi.workspace_id
       WHERE wi.id = $1 AND wi.status = 'pending'`,
      [invitationId]
    );

    if (invResult.rows.length === 0) {
      throw new Error('Invitation not found or already responded to');
    }

    const invitation = invResult.rows[0];

    // Verify the user is the invited user
    if (String(invitation.invited_user_id) !== String(userId)) {
      throw new Error('You are not authorized to reject this invitation');
    }

    // Mark invitation as rejected
    await db.query(
      `UPDATE workspace_invitations SET status = 'rejected', responded_at = NOW() WHERE id = $1`,
      [invitationId]
    );

    // Notify the workspace owner
    try {
      const ownerResult = await db.query(
        `SELECT user_id FROM workspace_members WHERE workspace_id = $1 AND role = 'owner' LIMIT 1`,
        [invitation.workspace_id]
      );

      if (ownerResult.rows.length > 0) {
        const userResult = await db.query(
          `SELECT username, display_name FROM users WHERE id = $1`,
          [userId]
        );
        const userName = userResult.rows[0]?.display_name || userResult.rows[0]?.username || 'Unknown';

        await notificationService.createInvitationResponseNotification(ownerResult.rows[0].user_id, {
          workspace_id: invitation.workspace_id,
          workspace_name: invitation.workspace_name,
          user_name: userName,
          status: 'rejected'
        });
      }
    } catch (notifError) {
      log.warn('[IAM] Failed to notify owner of rejection (non-fatal)', {
        error: notifError.message
      });
    }

    log.info('[IAM] Invitation rejected', {
      invitationId,
      workspaceId: invitation.workspace_id,
      userId
    });

    return {
      workspaceId: invitation.workspace_id,
      status: 'rejected'
    };
  } catch (error) {
    log.error('[IAM] Failed to reject invitation', {
      invitationId, userId, error: error.message
    });
    throw error;
  }
}

/**
 * Remove a member from a workspace.
 * Terminates active sessions for the removed user.
 * @param {number|string} workspaceId
 * @param {number|string} userId - User ID to remove
 * @returns {Object} Result
 */
async function removeMember(workspaceId, userId) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!userId) throw new Error('userId is required');

  try {
    // Check if the user is a member
    const memberResult = await db.query(
      `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    if (memberResult.rows.length === 0) {
      throw new Error('User is not a member of this workspace');
    }

    const memberRole = memberResult.rows[0].role;

    // Cannot remove the owner
    if (memberRole === 'owner') {
      throw new Error('Cannot remove the workspace owner');
    }

    // Terminate active sessions for this user in this workspace
    await db.query(
      `UPDATE os_sessions SET status = 'terminated', ended_at = NOW()
       WHERE workspace_id = $1 AND started_by = $2 AND status IN ('running', 'starting')`,
      [workspaceId, userId]
    );

    // Remove the member
    await db.query(
      `DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    log.info('[IAM] Member removed', { workspaceId, userId, previousRole: memberRole });

    return {
      workspaceId,
      userId,
      removed: true,
      previousRole: memberRole
    };
  } catch (error) {
    log.error('[IAM] Failed to remove member', {
      workspaceId, userId, error: error.message
    });
    throw error;
  }
}

/**
 * Change a member's role in a workspace.
 * Cannot change the owner's role.
 * @param {number|string} workspaceId
 * @param {number|string} userId - User ID whose role to change
 * @param {string} newRole - New role to assign
 * @returns {Object} Result with old and new role
 */
async function changeRole(workspaceId, userId, newRole) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!userId) throw new Error('userId is required');
  if (!newRole) throw new Error('newRole is required');

  // Validate role
  if (!isValidRole(newRole)) {
    throw new Error(`Invalid role: ${newRole}. Must be one of: ${VALID_ROLES.join(', ')}`);
  }

  try {
    // Get current role
    const memberResult = await db.query(
      `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    if (memberResult.rows.length === 0) {
      throw new Error('User is not a member of this workspace');
    }

    const currentRole = memberResult.rows[0].role;

    // Cannot change the owner's role
    if (currentRole === 'owner') {
      throw new Error('Cannot change the owner role. Transfer ownership instead.');
    }

    // Cannot promote to owner via this method
    if (newRole === 'owner') {
      throw new Error('Cannot assign owner role via role change. Use ownership transfer.');
    }

    // Update the role
    await db.query(
      `UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3`,
      [newRole, workspaceId, userId]
    );

    log.info('[IAM] Role changed', {
      workspaceId, userId, oldRole: currentRole, newRole
    });

    return {
      workspaceId,
      userId,
      oldRole: currentRole,
      newRole
    };
  } catch (error) {
    log.error('[IAM] Failed to change role', {
      workspaceId, userId, newRole, error: error.message
    });
    throw error;
  }
}

/**
 * Grant or revoke session access for a workspace member.
 * @param {number|string} workspaceId
 * @param {number|string} userId
 * @param {boolean} access - true to grant, false to revoke
 * @returns {Object} Result
 */
async function grantSessionAccess(workspaceId, userId, access) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!userId) throw new Error('userId is required');
  if (typeof access !== 'boolean') throw new Error('access must be a boolean');

  try {
    // Verify user is a member
    const memberResult = await db.query(
      `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    if (memberResult.rows.length === 0) {
      throw new Error('User is not a member of this workspace');
    }

    // Update session_access
    await db.query(
      `UPDATE workspace_members SET session_access = $1 WHERE workspace_id = $2 AND user_id = $3`,
      [access, workspaceId, userId]
    );

    // If revoking access, terminate active sessions
    if (!access) {
      await db.query(
        `UPDATE os_sessions SET status = 'terminated', ended_at = NOW()
         WHERE workspace_id = $1 AND started_by = $2 AND status IN ('running', 'starting')`,
        [workspaceId, userId]
      );
    }

    log.info('[IAM] Session access updated', {
      workspaceId, userId, access
    });

    return {
      workspaceId,
      userId,
      sessionAccess: access
    };
  } catch (error) {
    log.error('[IAM] Failed to update session access', {
      workspaceId, userId, access, error: error.message
    });
    throw error;
  }
}

/**
 * Check if a user has session access for a workspace.
 * Returns true if session_access=true OR role is 'owner' or 'admin'.
 * @param {number|string} workspaceId
 * @param {number|string} userId
 * @returns {boolean}
 */
async function checkSessionAccess(workspaceId, userId) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!userId) throw new Error('userId is required');

  try {
    const result = await db.query(
      `SELECT role, session_access FROM workspace_members 
       WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    if (result.rows.length === 0) {
      return false;
    }

    const member = result.rows[0];

    // Owners and admins always have session access
    if (member.role === 'owner' || member.role === 'admin') {
      return true;
    }

    // Members need explicit session_access grant
    return member.session_access === true;
  } catch (error) {
    log.error('[IAM] Failed to check session access', {
      workspaceId, userId, error: error.message
    });
    throw error;
  }
}

/**
 * List pending invitations for a specific user.
 * @param {number|string} userId
 * @returns {Array} List of pending invitations
 */
async function listPendingInvitations(userId) {
  if (!userId) throw new Error('userId is required');

  try {
    const result = await db.query(
      `SELECT wi.id, wi.workspace_id, wi.role, wi.message, wi.created_at, wi.expires_at,
              w.name as workspace_name,
              u.username as invited_by_username, u.display_name as invited_by_name
       FROM workspace_invitations wi
       INNER JOIN workspaces w ON w.id = wi.workspace_id
       INNER JOIN users u ON u.id = wi.invited_by
       WHERE wi.invited_user_id = $1 AND wi.status = 'pending'
       ORDER BY wi.created_at DESC`,
      [userId]
    );

    return result.rows.map(row => ({
      id: row.id,
      workspaceId: row.workspace_id,
      workspaceName: row.workspace_name,
      role: row.role,
      message: row.message,
      invitedBy: row.invited_by_username,
      invitedByName: row.invited_by_name,
      createdAt: row.created_at,
      expiresAt: row.expires_at
    }));
  } catch (error) {
    log.error('[IAM] Failed to list pending invitations', {
      userId, error: error.message
    });
    throw error;
  }
}

module.exports = {
  listMembers,
  inviteUser,
  acceptInvitation,
  rejectInvitation,
  removeMember,
  changeRole,
  grantSessionAccess,
  checkSessionAccess,
  listPendingInvitations,
  // Exported for testing
  VALID_ROLES,
  isValidRole
};
