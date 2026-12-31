const workspaceService = require('../services/workspaceService');
const notificationService = require('../services/notificationService');
const userService = require('../services/userService');
const { sendMail, renderDarkTemplate } = require('../services/mailer');
const { query } = require('../config/db');
const { PLAN_LIMITS } = require('../config/plans');

const isRDSConfigured = !!process.env.RDS_HOST;

/**
 * Create workspace
 */
exports.createWorkspace = async (req, res) => {
    try {
        const { name, description, avatar_url } = req.body;
        const userId = req.user.sub; // From auth middleware, using unique sub
        console.log('[createWorkspace] Starting for user:', userId, 'name:', name);

        if (!name) {
            return res.status(400).json({ error: 'Workspace name is required' });
        }

        // --- Quota Check: Workspaces ---
        console.log('[createWorkspace] Checking quota...');
        const userPlan = 'free';
        const limit = PLAN_LIMITS[userPlan].workspaces;

        if (limit !== Infinity) {
            console.log('[createWorkspace] Fetching current workspaces for quota check...');
            const currentWorkspaces = await workspaceService.getUserWorkspaces(userId);
            console.log('[createWorkspace] User has', currentWorkspaces.length, 'workspaces');
            const ownedWorkspaces = currentWorkspaces.filter(w => w.owner_id === userId || w.role === 'owner');
            console.log('[createWorkspace] User owns', ownedWorkspaces.length, 'workspaces, limit is', limit);

            if (ownedWorkspaces.length >= limit) {
                return res.status(403).json({
                    error: `Workspace limit reached for ${userPlan} plan. Upgrade to Pro for unlimited workspaces.`,
                    code: 'LIMIT_EXCEEDED'
                });
            }
        }

        console.log('[createWorkspace] Creating workspace via service...');
        const workspace = await workspaceService.createWorkspace(userId, name, description, avatar_url);
        console.log('[createWorkspace] Workspace created successfully:', workspace?.id);
        res.status(201).json({ message: 'Workspace created successfully', workspace });
    } catch (error) {
        console.error('[createWorkspace] ERROR:', error.message);
        console.error('[createWorkspace] Stack:', error.stack);
        // Include error details for debugging
        res.status(500).json({
            error: 'Failed to create workspace',
            details: error.message,
            stack: process.env.NODE_ENV !== 'production' ? error.stack : undefined
        });
    }
};

/**
 * Get user workspaces
 */
/**
 * Get user workspaces
 */
exports.getUserWorkspaces = async (req, res) => {
    try {
        const cognitoSub = req.user.sub;
        const userEmail = req.user.email;



        // 1. Get workspaces for the Cognito ID (current session ID)

        let workspaces = await workspaceService.getUserWorkspaces(cognitoSub);


        // 2. If the user has a database ID different from Cognito ID, get those too
        // (This happens for google users or older accounts)
        if (userEmail) {

            const dbUser = await userService.getUserByEmail(userEmail);
            console.log('[getUserWorkspaces] DB User found:', dbUser ? 'YES' : 'NO', dbUser?.id);

            if (dbUser && dbUser.id && dbUser.id !== cognitoSub) {
                console.log('[getUserWorkspaces] Also checking database user ID:', dbUser.id);
                const additionalWorkspaces = await workspaceService.getUserWorkspaces(dbUser.id);
                console.log('[getUserWorkspaces] Additional workspaces found:', additionalWorkspaces.length);

                // Merge and deduplicate by ID
                const existingIds = new Set(workspaces.map(w => w.id));
                for (const w of additionalWorkspaces) {
                    if (!existingIds.has(w.id)) {
                        workspaces.push(w);
                        existingIds.add(w.id);
                    }
                }
            }
        }



        // Self-healing: Ensure #general channel exists for all workspaces (Async)
        try {
            const messageService = require('../services/messageService');
            workspaces.forEach(w => {
                // Ensure owner_id is present. If fetched from workspaceService, it should be.
                if (w.id && w.owner_id) {
                    messageService.ensureGeneralChannel(w.id, w.owner_id).catch(err =>
                        console.error(`[getUserWorkspaces] Auto-create channel failed for ${w.id}:`, err.message)
                    );
                }
            });
        } catch (e) {
            console.error('[getUserWorkspaces] MessageService error:', e);
        }

        console.log('[getUserWorkspaces] Sending response: { workspaces: [...] }');
        res.json({ workspaces });
    } catch (error) {
        console.error('Get Workspaces Error:', error);
        console.error('Get Workspaces Error Stack:', error.stack);
        res.status(500).json({ error: 'Failed to fetch workspaces' });
    }
};

/**
 * Get workspace by ID
 */
exports.getWorkspaceById = async (req, res) => {
    try {
        const { id } = req.params;
        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) {
            return res.status(404).json({ error: 'Workspace not found' });
        }
        res.json(workspace);
    } catch (error) {
        console.error('Get Workspace By ID Error:', error);
        res.status(500).json({ error: 'Failed to get workspace' });
    }
};

/**
 * Update workspace
 */
exports.updateWorkspace = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.sub;
        const updates = req.body;

        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        // Check if user is owner (either via owner_id or role in workspace_members)
        let isOwner = workspace.owner_id === userId;

        if (!isOwner) {
            console.log('Not owner via owner_id, checking member role for user:', userId, 'in workspace:', id);
            const member = await workspaceService.getWorkspaceMember(id, userId);
            isOwner = member && (member.role === 'owner' || member.role === 'admin');
            console.log('Member check result:', { isOwner, role: member?.role });
        }

        if (!isOwner) {
            return res.status(403).json({ error: 'Only the owner or admin can update workspace settings' });
        }

        const updated = await workspaceService.updateWorkspace(id, updates);
        res.json({ message: 'Workspace updated', workspace: updated });
    } catch (error) {
        console.error('Update Workspace Error:', error);
        res.status(500).json({ error: 'Failed to update workspace' });
    }
};

/**
 * Delete workspace
 */
exports.deleteWorkspace = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.sub;

        // 1. Check if user owns multiple workspaces
        const userWorkspaces = await workspaceService.getUserWorkspaces(userId);
        const ownedWorkspaces = userWorkspaces.filter(w => w.owner_id === userId || w.role === 'owner');

        if (ownedWorkspaces.length <= 1) {
            // Check if the one they are trying to delete is indeed one of theirs (or the only one)
            const isTargetWorkspaceOwned = ownedWorkspaces.some(w => String(w.id) === String(id));
            if (isTargetWorkspaceOwned) {
                return res.status(400).json({
                    error: 'Cannot delete your last workspace. You must have at least one workspace.'
                });
            }
        }

        await workspaceService.deleteWorkspace(id, userId);
        res.json({ message: 'Workspace deleted successfully' });
    } catch (error) {
        console.error('Delete Workspace Error:', error);
        res.status(500).json({ error: error.message || 'Failed to delete workspace' });
    }
};

/**
 * Invite member
 */
exports.inviteMember = async (req, res) => {
    try {
        console.log('=== [inviteMember] FUNCTION CALLED ===');
        console.log('[inviteMember] req.params:', req.params);
        console.log('[inviteMember] req.body:', req.body);

        const { id } = req.params; // workspaceId
        const { email, userId, role = 'member', mcp_access = false } = req.body;
        const inviterId = req.user.sub;
        const inviterName = req.user.full_name || req.user.username;

        let targetEmail = email;
        let targetUser = null;

        // If userId provided, fetch email
        if (userId) {
            targetUser = await userService.getUserById(userId); // Works for both integer and UUID formats
            if (targetUser) {
                targetEmail = targetUser.email;
            } else if (!email) {
                return res.status(404).json({ error: 'User not found' });
            }
        }

        // Email validation
        if (!targetEmail || typeof targetEmail !== 'string') {
            return res.status(400).json({ error: 'Email or valid User ID is required' });
        }

        const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
        const trimmedEmail = targetEmail.trim().toLowerCase();

        if (!emailRegex.test(trimmedEmail) || trimmedEmail.length > 254) {
            return res.status(400).json({ error: 'Please provide a valid email address' });
        }

        // Prevent self-invitation
        if (trimmedEmail === req.user.email?.toLowerCase()) {
            return res.status(400).json({ error: 'You cannot invite yourself' });
        }

        // Role validation
        const validRoles = ['admin', 'member', 'viewer'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({ error: 'Invalid role. Must be admin, member, or viewer.' });
        }

        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        // Check if inviter is owner or admin (simplified for now)
        if (workspace.owner_id !== inviterId) {
            return res.status(403).json({ error: 'Only the owner can invite members' });
        }

        // --- Quota Check: Members ---
        // 1. Determine Workspace Plan (Default to 'free' for now)
        // Ideally, workspace object should have a 'plan' field.
        const workspacePlan = workspace.plan || 'free';
        const memberLimit = PLAN_LIMITS[workspacePlan].membersPerWorkspace;

        if (memberLimit !== Infinity) {
            const currentMembers = await workspaceService.getWorkspaceMembers(id);
            // Count active + pending members
            const count = currentMembers.filter(m => m.status === 'active' || m.status === 'pending').length;

            if (count >= memberLimit) {
                return res.status(403).json({
                    error: `Member limit reached for ${workspacePlan} plan. Upgrade to Pro for unlimited members.`,
                    code: 'LIMIT_EXCEEDED'
                });
            }
        }

        // Check for duplicate membership/invitation
        const existingMember = await workspaceService.getWorkspaceMemberByEmail(id, trimmedEmail);
        if (existingMember) {
            return res.status(409).json({
                error: existingMember.status === 'active'
                    ? 'User is already a member of this workspace'
                    : 'User has already been invited'
            });
        }

        // Add member with pending status
        const invitation = await workspaceService.addWorkspaceMember(id, null, trimmedEmail, role, 'pending', inviterId, mcp_access);

        // Check if user already exists
        const user = await userService.getUserByEmail(trimmedEmail);
        console.log('[inviteMember] Looking up user by email:', trimmedEmail);
        console.log('[inviteMember] User found:', user ? 'YES' : 'NO');
        if (user) {
            console.log('[inviteMember] User details - id:', user.id, 'sub:', user.sub, 'cognito_username:', user.cognito_username);
        }

        const appUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
        let ctaUrl = `${appUrl}/profile?view=workspace&tab=members`;
        let body = `You have been invited to join the workspace "${workspace.name}" by ${inviterName}.`;
        let ctaText = 'View Invitation';

        if (user) {
            // Determine correct user ID (RDS uses int id, notification service may expect string UUID)
            // However, our notificationService uses USER#{userId} as PK.
            // user.id is an integer in RDS. Convert to string where needed.
            // But wait, our auth uses sub (UUID).
            // If user is from RDS, do we have sub? Yes, cognito_username/user_sub.
            const targetUserId = user.sub || user.cognito_username || user.id;
            console.log('[inviteMember] Creating notification for targetUserId:', targetUserId);

            // Send in-app notification
            const notification = await notificationService.createWorkspaceInvitationNotification(targetUserId, {
                id: invitation.id,
                workspace_id: id,
                workspace_name: workspace.name,
                workspace_avatar: workspace.avatar_url,
                invited_by: inviterId,
                invited_by_name: inviterName
            });
            console.log('[inviteMember] Notification created:', notification ? notification.id : 'FAILED');

            // Broadcast via WebSocket
            const io = req.app.get('io');
            if (io) {
                io.to(`user:${targetUserId}`).emit('notification', notification);
            }
        } else {
            console.log('[inviteMember] User not found, sending signup email only');
            // Non-existent user, send signup link
            ctaUrl = `${appUrl}/auth?mode=signup&invite=${invitation.id}&email=${encodeURIComponent(trimmedEmail)}`;
            ctaText = 'Sign Up and Join';
            body += ` Since you don't have an account yet, please sign up using the link below to join the workspace automatically.`;
        }

        // Send email
        const html = renderDarkTemplate({
            title: 'Workspace Invitation',
            body,
            ctaText,
            ctaUrl
        });

        await sendMail({
            to: trimmedEmail,
            subject: `Invitation to join ${workspace.name} on Genofx`,
            html
        });

        res.json({ message: 'Invitation sent successfully', invitation });
    } catch (error) {
        console.error('Invite Member Error:', error);
        res.status(500).json({ error: 'Failed to send invitation' });
    }
};

/**
 * Accept invitation
 */
exports.acceptInvitation = async (req, res) => {
    try {
        const { workspaceId } = req.body;
        const userId = req.user.sub;
        const userEmail = req.user.email;
        const userName = req.user.full_name || req.user.username;

        const workspace = await workspaceService.getWorkspaceById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ error: 'Workspace not found' });
        }

        // Check if member entry exists by email (pending invitation)
        let member = await workspaceService.getWorkspaceMemberByEmail(workspaceId, userEmail);

        if (member && member.status === 'pending') {
            // It's an email invitation, claim it
            await workspaceService.claimWorkspaceInvitations(userId, userEmail);
        } else {
            // Check by userId
            member = await workspaceService.getWorkspaceMember(workspaceId, userId);
            if (!member || member.status !== 'pending') {
                if (member?.status === 'active') return res.json({ message: 'Invitation already accepted' });
                return res.status(404).json({ error: 'Invitation not found or invalid' });
            }
            // Update status to active
            await workspaceService.updateWorkspaceMember(workspaceId, userId, { status: 'active' });
        }

        // Resolve owner ID for notifications
        let targetOwnerId = workspace.owner_id;
        if (typeof workspace.owner_id === 'number') {
            const owner = await userService.getUserById(workspace.owner_id);
            if (owner) {
                targetOwnerId = owner.cognito_username || owner.sub || owner.id;
            }
        }

        // Notify owner
        const notification = await notificationService.createInvitationResponseNotification(targetOwnerId, {
            workspace_id: workspaceId,
            workspace_name: workspace.name,
            user_name: userName,
            user_email: userEmail,
            status: 'accepted'
        });

        // Broadcast via WebSocket
        const io = req.app.get('io');
        if (io) {
            io.to(`user:${targetOwnerId}`).emit('notification', notification);
        }

        res.json({ message: 'Invitation accepted' });
    } catch (error) {
        console.error('Accept Invitation Error:', error);
        res.status(500).json({ error: 'Failed to accept invitation' });
    }
};

/**
 * Reject invitation
 */
exports.rejectInvitation = async (req, res) => {
    try {
        const { workspaceId } = req.body;
        const userId = req.user.sub;
        const userEmail = req.user.email;
        const userName = req.user.full_name || req.user.username;

        const workspace = await workspaceService.getWorkspaceById(workspaceId);
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        // Remove by userId or email
        await workspaceService.removeWorkspaceMember(workspaceId, userId);
        await workspaceService.removeWorkspaceMemberByEmail(workspaceId, userEmail);

        // Resolve owner ID for notifications
        let targetOwnerId = workspace.owner_id;
        if (typeof workspace.owner_id === 'number') {
            const owner = await userService.getUserById(workspace.owner_id);
            if (owner) {
                targetOwnerId = owner.cognito_username || owner.sub || owner.id;
            }
        }

        // Notify owner
        const notification = await notificationService.createInvitationResponseNotification(targetOwnerId, {
            workspace_id: workspaceId,
            workspace_name: workspace.name,
            user_name: userName,
            status: 'rejected'
        });

        // Broadcast via WebSocket
        const io = req.app.get('io');
        if (io) {
            io.to(`user:${targetOwnerId}`).emit('notification', notification);
        }

        res.json({ message: 'Invitation rejected' });
    } catch (error) {
        console.error('Reject Invitation Error:', error);
        res.status(500).json({ error: 'Failed to reject invitation' });
    }
};

/**
 * Leave workspace
 */
exports.leaveWorkspace = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.sub;

        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        if (workspace.owner_id === userId) {
            return res.status(400).json({ error: 'Owners cannot leave their own workspace. Transfer ownership first or delete the workspace.' });
        }

        await workspaceService.removeWorkspaceMember(id, userId);
        res.json({ message: 'Left workspace successfully' });
    } catch (error) {
        console.error('Leave Workspace Error:', error);
        res.status(500).json({ error: 'Failed to leave workspace' });
    }
};

/**
 * Remove member
 */
exports.removeMember = async (req, res) => {
    try {
        const { id, userId: targetUserId } = req.params;
        const requesterId = req.user.sub;

        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        // Only owner can remove members
        if (workspace.owner_id !== requesterId) {
            return res.status(403).json({ error: 'Only the workspace owner can remove members' });
        }

        if (targetUserId === requesterId) {
            return res.status(400).json({ error: 'You cannot remove yourself. Use leave instead.' });
        }

        await workspaceService.removeWorkspaceMember(id, targetUserId);
        res.json({ message: 'Member removed successfully' });
    } catch (error) {
        console.error('Remove Member Error:', error);
        res.status(500).json({ error: 'Failed to remove member' });
    }
};

/**
 * Update member (role or mcp_access)
 */
exports.updateMember = async (req, res) => {
    try {
        const { id, userId: targetUserId } = req.params;
        const { role, mcp_access } = req.body;
        const requesterId = req.user.sub;

        const workspace = await workspaceService.getWorkspaceById(id);
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        if (workspace.owner_id !== requesterId) {
            return res.status(403).json({ error: 'Only the workspace owner can update member settings' });
        }

        const updates = {};
        if (role) {
            if (!['admin', 'member'].includes(role)) {
                return res.status(400).json({ error: 'Invalid role' });
            }
            updates.role = role;
        }
        if (mcp_access !== undefined) {
            updates.mcp_access = mcp_access;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No updates provided' });
        }

        const updated = await workspaceService.updateWorkspaceMember(id, targetUserId, updates);
        res.json({ message: 'Member updated successfully', member: updated });
    } catch (error) {
        console.error('Update Member Error:', error);
        res.status(500).json({ error: 'Failed to update member' });
    }
};

/**
 * Transfer ownership
 */
exports.transferOwnership = async (req, res) => {
    try {
        const { id } = req.params;
        const { newOwnerId } = req.body;
        const requesterId = req.user.sub;

        const workspace = await workspaceService.getWorkspaceById(id);
        if (workspace.owner_id !== requesterId) {
            return res.status(403).json({ error: 'Only the current owner can transfer ownership' });
        }

        // Verify new owner is a member
        const member = await workspaceService.getWorkspaceMember(id, newOwnerId);
        if (!member || member.status !== 'active') {
            return res.status(400).json({ error: 'New owner must be an active member of the workspace' });
        }

        await workspaceService.transferWorkspaceOwnership(id, requesterId, newOwnerId);
        res.json({ message: 'Ownership transferred successfully' });
    } catch (error) {
        console.error('Transfer Ownership Error:', error);
        res.status(500).json({ error: 'Failed to transfer ownership' });
    }
};

/**
 * Get workspace members
 */
exports.getWorkspaceMembers = async (req, res) => {
    try {
        const { id } = req.params;
        let members = await workspaceService.getWorkspaceMembers(id);

        // Transform RDS flat structure to nested 'user' object if needed
        // Fetch user details if missing
        members = await Promise.all(members.map(async (m) => {
            if (m.username) {
                // RDS flat structure detected
                return {
                    ...m,
                    user: {
                        id: m.user_id,
                        username: m.username,
                        full_name: m.full_name,
                        avatar_url: m.avatar_url,
                        email: m.email
                    }
                };
            } else if (!m.user && m.user_id) {
                // Missing user details — fetch them
                try {
                    const u = await userService.getUserById(m.user_id);
                    if (u) {
                        return {
                            ...m,
                            user: {
                                id: u.id,
                                username: u.username,
                                full_name: u.full_name,
                                avatar_url: u.avatar_url,
                                email: u.email
                            }
                        };
                    }
                } catch (e) {
                    console.error("Failed to fetch user for member:", m.user_id);
                }
                return { ...m, user: { username: 'Unknown' } };
            }
            return m;
        }));

        // Filter out broken users
        members = members.filter(m => m.user && m.user.username !== 'Unknown');

        // Ensure Owner is Present
        try {
            const workspace = await workspaceService.getWorkspaceById(id);
            if (workspace && workspace.owner_id) {
                const ownerInList = members.find(m => String(m.user.id) === String(workspace.owner_id));
                if (!ownerInList) {
                    const owner = await userService.getUserById(workspace.owner_id);
                    if (owner) {
                        members.unshift({
                            id: 'owner-' + workspace.owner_id,
                            user_id: owner.id,
                            workspace_id: id,
                            role: 'owner',
                            status: 'active',
                            joined_at: workspace.created_at || new Date().toISOString(),
                            user: {
                                id: owner.id,
                                username: owner.username,
                                full_name: owner.full_name,
                                avatar_url: owner.avatar_url,
                                email: owner.email
                            }
                        });
                    }
                }
            }
        } catch (err) {
            console.error('[getWorkspaceMembers] Failed to ensure owner:', err);
        }

        res.json({ members });
    } catch (error) {
        console.error('Get Members Error:', error);
        res.status(500).json({ error: 'Failed to fetch members' });
    }
};

/**
 * Get user notifications
 */
exports.getNotifications = async (req, res) => {
    try {
        const cognitoSub = req.user.sub;
        const userEmail = req.user.email;
        console.log('[getNotifications] Cognito sub:', cognitoSub);
        console.log('[getNotifications] User email:', userEmail);

        // First, get notifications using the Cognito sub
        let notifications = [];
        try {
            notifications = await notificationService.getUserNotifications(cognitoSub);
            console.log('[getNotifications] Found via Cognito sub:', notifications.length);
        } catch (serviceError) {
            console.warn('[getNotifications] Failed to fetch via Cognito sub:', serviceError?.message || serviceError);
            notifications = [];
        }

        // If no notifications found, try to find by the user's database ID
        // (for cases where notifications were created before Cognito sub was synced)
        if (notifications.length === 0 && userEmail) {
            try {
                const dbUser = await userService.getUserByEmail(userEmail);
                if (dbUser && dbUser.id && dbUser.id !== cognitoSub) {
                    console.log('[getNotifications] Also checking database user ID:', dbUser.id);
                    const additionalNotifications = await notificationService.getUserNotifications(dbUser.id);
                    notifications = [...notifications, ...additionalNotifications];
                    console.log('[getNotifications] Found via DB ID:', additionalNotifications.length);
                }
            } catch (dbFallbackError) {
                console.warn('[getNotifications] DB fallback lookup failed:', dbFallbackError?.message || dbFallbackError);
            }
        }

        console.log('[getNotifications] Total notifications:', notifications.length);
        res.json({ notifications });
    } catch (error) {
        console.error('Get Notifications Error:', error);
        res.json({ notifications: [] });
    }
};

/**
 * Mark notification as read
 */
exports.markNotificationRead = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.sub;
        await notificationService.markNotificationAsRead(userId, id);
        res.json({ message: 'Notification marked as read' });
    } catch (error) {
        console.error('Mark Notification Error:', error);
        res.status(500).json({ error: 'Failed to mark notification as read' });
    }
};

/**
 * Delete notification
 */
exports.deleteNotification = async (req, res) => {
    try {
        const { id } = req.params;
        const userId = req.user.sub;
        await notificationService.deleteNotification(userId, id);
        res.json({ message: 'Notification deleted' });
    } catch (error) {
        console.error('Delete Notification Error:', error);
        res.status(500).json({ error: 'Failed to delete notification' });
    }
};

/**
 * Mark all notifications as read
 */
/**
 * Mark all notifications as read
 */
exports.markAllNotificationsRead = async (req, res) => {
    try {
        const cognitoSub = req.user.sub;
        const userEmail = req.user.email;

        // Mark for Cognito ID
        await notificationService.markAllNotificationsAsRead(cognitoSub);

        // Mark for DB ID if different
        if (userEmail) {
            const dbUser = await userService.getUserByEmail(userEmail);
            if (dbUser && dbUser.id && dbUser.id !== cognitoSub) {
                await notificationService.markAllNotificationsAsRead(dbUser.id);
            }
        }

        res.json({ message: 'All notifications marked as read' });
    } catch (error) {
        console.error('Mark All Notifications Error:', error);
        res.status(500).json({ error: 'Failed to mark all notifications as read' });
    }
};

/**
 * Delete all read notifications
 */
exports.deleteReadNotifications = async (req, res) => {
    try {
        const cognitoSub = req.user.sub;
        const userEmail = req.user.email;

        // Delete for Cognito ID
        await notificationService.deleteReadNotifications(cognitoSub);

        // Delete for DB ID if different
        if (userEmail) {
            const dbUser = await userService.getUserByEmail(userEmail);
            if (dbUser && dbUser.id && dbUser.id !== cognitoSub) {
                await notificationService.deleteReadNotifications(dbUser.id);
            }
        }

        res.json({ message: 'Read notifications deleted' });
    } catch (error) {
        console.error('Delete Read Error:', error);
        res.status(500).json({ error: 'Failed to delete read notifications' });
    }
};
