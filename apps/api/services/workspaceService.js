const { dynamo, TABLE_NAME, query } = require('../config/db');
const { PutCommand, QueryCommand, UpdateCommand, GetCommand, DeleteCommand, BatchWriteCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { v4: uuidv4 } = require('uuid');
const { log } = require('../utils/logger');

const isRDSConfigured = !!process.env.RDS_HOST;

// ==================== WORKSPACE CRUD ====================

/**
 * Create a new workspace
 */
exports.createWorkspace = async (ownerId, name, description = '', avatarUrl = '') => {
    const workspaceId = uuidv4();
    const timestamp = new Date().toISOString();
    log.debug('Creating workspace', { isRDSConfigured, ownerId, name });

    // RDS
    if (isRDSConfigured) {
        try {
            log.debug('Creating workspace using RDS', { ownerId });

            // Resolve Cognito sub to RDS user ID
            const userService = require('./userService');
            const user = await userService.getUserFromRDS(ownerId);

            if (!user || !user.id) {
                // User not in RDS - fallback to database
                log.warn('User not in RDS, falling back to database', { ownerId });
            } else {
                const rdsOwnerId = user.id;
                log.debug('Resolved RDS user ID', { rdsOwnerId, cognitoSub: ownerId });

                // Enforce workspace limit per plan
                const { PLAN_LIMITS } = require('../config/plans');
                const { canCreateWorkspace } = require('./workspacePlanService');
                const { allowed, current, limit } = await canCreateWorkspace(rdsOwnerId);
                if (!allowed) {
                    const err = new Error(`Workspace limit reached (${current}/${limit}). Upgrade a workspace to a paid plan to create more.`);
                    err.code = 'WORKSPACE_LIMIT_REACHED';
                    err.current = current;
                    err.limit = limit;
                    throw err;
                }

                const sql = `
                    INSERT INTO workspaces (name, owner_id, avatar_url, settings, plan, created_at)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    RETURNING id, name, owner_id, avatar_url, plan, created_at
                `;
                const settings = JSON.stringify({ description });
                const res = await query(sql, [name, rdsOwnerId, avatarUrl, settings, 'free', timestamp]);

                // Also add owner as a member
                const memberSql = `
                    INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
                    VALUES ($1, $2, 'owner', 'active', $3)
                `;
                await query(memberSql, [res.rows[0].id, rdsOwnerId, timestamp]);

                log.info('Workspace created in RDS', { workspaceId: res.rows[0].id, name, ownerId });

                // Create default #general channel
                try {
                    const messageService = require('./messageService');
                    await messageService.createChannel(
                        res.rows[0].id,
                        'general',
                        'General discussion channel',
                        ownerId, // Use Cognito sub for channel owner
                        [ownerId]
                    );
                    log.info('Created default general channel', { workspaceId: res.rows[0].id });
                } catch (channelError) {
                    log.error('Failed to create default channel', { workspaceId: res.rows[0].id, error: channelError.message });
                }

                return {
                    id: res.rows[0].id.toString(),
                    name: res.rows[0].name,
                    owner_id: ownerId, // Return Cognito sub for frontend
                    avatar_url: avatarUrl,
                    description,
                    created_at: timestamp
                };
            }
        } catch (error) {
            log.error('RDS error creating workspace', { error: error.message, stack: error.stack, ownerId });
            log.info('RDS failed, falling back to database', { ownerId });
        }
    }

    // database fallback (stub — workspace not actually saved to any persistent store)
    log.warn('[createWorkspace] Falling back to dynamo stub — workspace will not persist', { ownerId });
    log.debug('Creating workspace using database', { workspaceId, name });
    const workspace = {
        PK: `WORKSPACE#${workspaceId}`,
        SK: `METADATA`,
        id: workspaceId,
        name,
        description,
        avatar_url: avatarUrl,
        owner_id: ownerId,
        created_at: timestamp,
        updated_at: timestamp,
        type: 'workspace'
    };

    log.debug('Putting workspace item in database', { workspaceId });
    await dynamo.send(new PutCommand({
        TableName: TABLE_NAME,
        Item: workspace
    }));
    log.info('Workspace item created in database (stub)', { workspaceId });
    // Skip addWorkspaceMember here — workspaceId is a UUID, not an integer RDS ID

    return workspace;
};

/**
 * Get workspace by ID
 */
exports.getWorkspaceById = async (workspaceId) => {
    // RDS — only attempt if workspaceId looks like an integer (not a database UUID)
    const isIntegerId = /^\d+$/.test(String(workspaceId));
    if (isRDSConfigured && isIntegerId) {
        try {
            const sql = 'SELECT * FROM workspaces WHERE id = $1';
            const res = await query(sql, [parseInt(workspaceId, 10)]);
            if (res.rows.length === 0) return null;

            const workspace = res.rows[0];
            return {
                id: workspace.id.toString(),
                name: workspace.name,
                owner_id: workspace.owner_id,
                avatar_url: workspace.avatar_url,
                description: workspace.settings?.description || '',
                created_at: workspace.created_at
            };
        } catch (error) {
            log.error('RDS error getting workspace by ID', { workspaceId, error: error.message, stack: error.stack });
            return null;
        }
    }

    // database
    const result = await dynamo.send(new GetCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `WORKSPACE#${workspaceId}`,
            SK: 'METADATA'
        }
    }));

    return result.Item || null;
};

/**
 * Get all workspaces for a user
 */
exports.getUserWorkspaces = async (userId) => {
    // RDS
    if (isRDSConfigured) {
        try {
            // Resolve Cognito sub (UUID) to RDS integer user ID
            const userService = require('./userService');
            const rdsUser = await userService.getUserFromRDS(userId);

            if (rdsUser && rdsUser.id) {
                const rdsUserId = rdsUser.id;
                const sql = `
                    SELECT w.*, wm.role
                    FROM workspaces w
                    INNER JOIN workspace_members wm ON w.id = wm.workspace_id
                    WHERE wm.user_id = $1 AND wm.role IN ('owner', 'admin', 'member')
                    ORDER BY w.created_at DESC
                `;
                const res = await query(sql, [rdsUserId]);
                // If RDS has workspaces for this user, return them
                if (res.rows.length > 0) {
                    return res.rows.map(row => ({
                        id: row.id.toString(),
                        name: row.name,
                        owner_id: row.owner_id,
                        avatar_url: row.avatar_url,
                        description: row.settings?.description || '',
                        role: row.role,
                        created_at: row.created_at
                    }));
                }
                // RDS user exists but no workspaces yet — fall through to database
                log.info('User in RDS but no RDS workspaces found, checking database', { userId, rdsUserId });
            } else {
                log.info('User not found in RDS, checking database', { userId });
            }
        } catch (error) {
            log.error('RDS error getting user workspaces', { userId, error: error.message, stack: error.stack });
            // Fall through to database on RDS error
        }
    }

    // database
    try {
        // First try GSI1 (for members)
        const memberResult = await dynamo.send(new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: 'GSI1',
            KeyConditionExpression: 'GSI1PK = :pk',
            ExpressionAttributeValues: {
                ':pk': `USER#${userId}#WORKSPACES`
            }
        }));

        let memberItems = memberResult.Items || [];

        // Fallback: If GSI1 is empty or not working, scan for workspaces where owner_id = userId
        if (memberItems.length === 0) {
            const scanResult = await dynamo.send(new ScanCommand({
                TableName: TABLE_NAME,
                FilterExpression: 'owner_id = :userId AND #type = :type',
                ExpressionAttributeNames: { '#type': 'type' },
                ExpressionAttributeValues: {
                    ':userId': userId,
                    ':type': 'workspace'
                }
            }));

            if (scanResult.Items && scanResult.Items.length > 0) {
                return scanResult.Items.map(item => ({
                    ...item,
                    role: 'owner',
                    status: 'active'
                }));
            }
            return [];
        }

        // Fetch METADATA for each workspace
        const workspaces = await Promise.all(memberItems.map(async (member) => {
            try {
                const workspaceId = member.workspace_id;
                const metaResult = await dynamo.send(new GetCommand({
                    TableName: TABLE_NAME,
                    Key: {
                        PK: `WORKSPACE#${workspaceId}`,
                        SK: 'METADATA'
                    }
                }));

                if (metaResult.Item) {
                    return {
                        ...metaResult.Item,
                        role: member.role,
                        joined_at: member.joined_at
                    };
                }
                return null;
            } catch (error) {
                log.error('Error fetching workspace metadata', { workspaceId: member.workspace_id, error: error.message });
                return null;
            }
        }));

        return workspaces.filter(w => w !== null);
    } catch (error) {
        log.error('database error getting user workspaces', { userId, error: error.message, stack: error.stack });
        return [];
    }
};

/**
 * Update workspace
 */
exports.updateWorkspace = async (workspaceId, updates) => {
    const timestamp = new Date().toISOString();

    // Ensure updates is an object and not empty
    if (!updates || typeof updates !== 'object' || Object.keys(updates).length === 0) {
        return await exports.getWorkspaceById(workspaceId);
    }

    // RDS
    if (isRDSConfigured) {
        try {
            const { name, description, avatar_url } = updates;
            const settings = description ? JSON.stringify({ description }) : undefined;

            let sql = 'UPDATE workspaces SET updated_at = $1';
            const params = [timestamp];
            let paramIndex = 2;

            if (name) {
                sql += `, name = $${paramIndex}`;
                params.push(name);
                paramIndex++;
            }
            if (avatar_url !== undefined) {
                sql += `, avatar_url = $${paramIndex}`;
                params.push(avatar_url);
                paramIndex++;
            }
            if (settings) {
                sql += `, settings = $${paramIndex}`;
                params.push(settings);
                paramIndex++;
            }

            sql += ` WHERE id = $${paramIndex} RETURNING *`;
            params.push(workspaceId);

            const res = await query(sql, params);
            return res.rows[0];
        } catch (error) {
            log.error('RDS error updating workspace', { workspaceId, error: error.message, stack: error.stack });
            // Fallback to database if RDS fails
        }
    }

    // database
    const updateExpression = [];
    const removeExpression = [];
    const expressionAttributeNames = {};
    const expressionAttributeValues = { ':updated_at': timestamp };

    // Filter out undefined and restricted fields, and ensure we have at least one field to update
    const restrictedFields = ['PK', 'SK', 'id', 'created_at', 'owner_id', 'type'];
    const validUpdates = Object.keys(updates).filter(key =>
        updates[key] !== undefined && !restrictedFields.includes(key)
    );

    if (validUpdates.length === 0) {
        log.debug('No valid updates for workspace', { workspaceId });
        return await exports.getWorkspaceById(workspaceId);
    }

    validUpdates.forEach((key, index) => {
        const value = updates[key];
        const attrName = `#attr${index}`;

        if (value === null || value === undefined) {
            removeExpression.push(attrName);
            expressionAttributeNames[attrName] = key;
        } else {
            const attrValue = `:val${index}`;
            updateExpression.push(`${attrName} = ${attrValue}`);
            expressionAttributeNames[attrName] = key;
            expressionAttributeValues[attrValue] = value;
        }
    });

    let updateExp = `SET updated_at = :updated_at`;
    if (updateExpression.length > 0) {
        updateExp += `, ${updateExpression.join(', ')}`;
    }

    // Add REMOVE clause if needed
    let finalUpdateExpression = updateExp;
    if (removeExpression.length > 0) {
        finalUpdateExpression += ` REMOVE ${removeExpression.join(', ')}`;
    }

    try {
        log.debug('Updating workspace in database', { workspaceId, updateExpression: finalUpdateExpression });
        await dynamo.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `WORKSPACE#${workspaceId}`,
                SK: 'METADATA'
            },
            UpdateExpression: finalUpdateExpression,
            ExpressionAttributeNames: expressionAttributeNames,
            ExpressionAttributeValues: expressionAttributeValues
        }));

        return await exports.getWorkspaceById(workspaceId);
    } catch (error) {
        log.error('database error updating workspace', { workspaceId, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * Delete workspace (owner only)
 */
exports.deleteWorkspace = async (workspaceId, userId) => {
    // Verify ownership
    const workspace = await exports.getWorkspaceById(workspaceId);
    if (!workspace || workspace.owner_id !== userId) {
        throw new Error('Only the workspace owner can delete the workspace');
    }

    // RDS
    if (isRDSConfigured) {
        try {
            // CASCADE will handle workspace_members deletion
            await query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
            return true;
        } catch (error) {
            log.error('RDS error deleting workspace', { workspaceId, error: error.message, stack: error.stack });
            throw error;
        }
    }

    // database - delete workspace and all related items (metadata, members, settings, etc.)
    try {
        // Query all items with the workspace PK
        const result = await dynamo.send(new QueryCommand({
            TableName: TABLE_NAME,
            KeyConditionExpression: 'PK = :pk',
            ExpressionAttributeValues: {
                ':pk': `WORKSPACE#${workspaceId}`
            }
        }));

        const items = result.Items || [];
        if (items.length === 0) return true;

        const deleteRequests = items.map(item => ({
            DeleteRequest: {
                Key: {
                    PK: item.PK,
                    SK: item.SK
                }
            }
        }));

        // Batch delete (max 25 items per request)
        for (let i = 0; i < deleteRequests.length; i += 25) {
            const batch = deleteRequests.slice(i, i + 25);
            await dynamo.send(new BatchWriteCommand({
                RequestItems: {
                    [TABLE_NAME]: batch
                }
            }));
        }
    } catch (error) {
        log.error('database error during workspace cleanup', { workspaceId, error: error.message, stack: error.stack });
        throw error;
    }

    return true;
};

/**
 * Transfer workspace ownership
 */
exports.transferWorkspaceOwnership = async (workspaceId, oldOwnerId, newOwnerId) => {
    // RDS
    if (isRDSConfigured) {
        try {
            await query('BEGIN');
            await query('UPDATE workspaces SET owner_id = $1 WHERE id = $2', [newOwnerId, workspaceId]);
            await query('UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3', ['admin', workspaceId, oldOwnerId]);
            await query('UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3', ['owner', workspaceId, newOwnerId]);
            await query('COMMIT');
            return true;
        } catch (error) {
            await query('ROLLBACK');
            log.error('RDS error transferring workspace ownership', { workspaceId, newOwnerId, oldOwnerId, error: error.message, stack: error.stack });
            throw error;
        }
    }
    return true;
};

// ==================== WORKSPACE MEMBERS ====================

/**
 * Add member to workspace (for invitations)
 */
exports.addWorkspaceMember = async (workspaceId, userId, email, role = 'member', status = 'pending', invitedBy, mcpAccess = false) => {
    const timestamp = new Date().toISOString();
    const memberId = uuidv4();

    // Only use RDS when workspaceId is an integer (UUID means we're in the legacy fallback path)
    const isIntegerWorkspaceId = /^\d+$/.test(String(workspaceId));

    // RDS
    if (isRDSConfigured && isIntegerWorkspaceId) {
        try {
            const sql = `
                INSERT INTO workspace_members (workspace_id, user_id, email, role, status, invited_by, invited_at, joined_at, mcp_access)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                ON CONFLICT (workspace_id, email) DO UPDATE SET
                    status = EXCLUDED.status,
                    role = EXCLUDED.role,
                    mcp_access = EXCLUDED.mcp_access
                RETURNING *
            `;
            const joinedAt = status === 'active' ? timestamp : null;
            const res = await query(sql, [workspaceId, userId, email, role, status, invitedBy, timestamp, joinedAt, mcpAccess]);
            return res.rows[0];
        } catch (error) {
            log.error('RDS error adding workspace member', { workspaceId, userId, error: error.message, stack: error.stack });
            throw error;
        }
    }

    // database
    const member = {
        PK: `WORKSPACE#${workspaceId}`,
        SK: `MEMBER#${userId || email}`,
        GSI1PK: userId ? `USER#${userId}#WORKSPACES` : `EMAIL#${email}#INVITATIONS`,
        GSI1SK: `WORKSPACE#${workspaceId}`,
        id: memberId,
        workspace_id: workspaceId,
        user_id: userId,
        role,
        status,
        invited_by: invitedBy,
        invited_at: timestamp,
        joined_at: status === 'active' ? timestamp : null,
        mcp_access: mcpAccess,
        type: 'workspace_member'
    };

    // Only add email if it exists (EmailIndex requires string, not NULL)
    if (email) {
        member.email = email;
    }

    await dynamo.send(new PutCommand({
        TableName: TABLE_NAME,
        Item: member
    }));

    return member;
};

/**
 * Get all members of a workspace
 */
exports.getWorkspaceMembers = async (workspaceId) => {
    // RDS — only query if workspaceId is an integer (RDS-native)
    const workspaceIsInt = /^\d+$/.test(String(workspaceId));
    if (isRDSConfigured && workspaceIsInt) {
        try {
            const sql = `
                SELECT wm.*, u.username, u.full_name, u.avatar_url, u.email as user_email
                FROM workspace_members wm
                LEFT JOIN users u ON wm.user_id = u.id
                WHERE wm.workspace_id = $1
                ORDER BY wm.joined_at DESC
            `;
            const res = await query(sql, [parseInt(workspaceId, 10)]);
            return res.rows;
        } catch (error) {
            log.error('RDS error getting workspace members', { workspaceId, error: error.message, stack: error.stack });
            return [];
        }
    }

    // database
    const result = await dynamo.send(new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
        ExpressionAttributeValues: {
            ':pk': `WORKSPACE#${workspaceId}`,
            ':sk': 'MEMBER#'
        }
    }));

    return (result.Items || []).map(item => ({
        ...item,
        id: item.user_id || (item.SK ? item.SK.replace('MEMBER#', '') : null)
    }));
};

/**
 * Update member role or status
 */
exports.updateWorkspaceMember = async (workspaceId, userId, updates) => {
    // Ensure updates is an object and not empty
    if (!updates || typeof updates !== 'object' || Object.keys(updates).length === 0) {
        return await exports.getWorkspaceMember(workspaceId, userId);
    }

    // RDS
    if (isRDSConfigured) {
        try {
            const keys = Object.keys(updates);
            const setClauses = [];
            const params = [];
            let paramIndex = 1;

            keys.forEach(key => {
                setClauses.push(`${key} = $${paramIndex}`);
                params.push(updates[key]);
                paramIndex++;
            });

            if (updates.status === 'active') {
                setClauses.push(`joined_at = $${paramIndex}`);
                params.push(new Date().toISOString());
                paramIndex++;
            }

            const sql = `
                UPDATE workspace_members 
                SET ${setClauses.join(', ')} 
                WHERE workspace_id = $${paramIndex} AND user_id = $${paramIndex + 1} 
                RETURNING *
            `;
            params.push(workspaceId, userId);

            const res = await query(sql, params);
            return res.rows[0];
        } catch (error) {
            console.error('RDS Error (updateWorkspaceMember):', error.message);
            // Fallback to database if RDS fails
        }
    }

    // database
    const updateExpression = [];
    const expressionAttributeNames = {};
    const expressionAttributeValues = {};

    const restrictedFields = ['PK', 'SK', 'workspace_id', 'user_id', 'GSI1PK', 'GSI1SK', 'type'];
    const validUpdates = Object.keys(updates).filter(key =>
        updates[key] !== undefined && !restrictedFields.includes(key)
    );

    if (validUpdates.length === 0 && updates.status !== 'active') {
        log.debug('No valid updates for workspace member', { userId, workspaceId });
        return await exports.getWorkspaceMember(workspaceId, userId);
    }

    validUpdates.forEach((key, index) => {
        const attrName = `#attr${index}`;
        const attrValue = `:val${index}`;
        updateExpression.push(`${attrName} = ${attrValue}`);
        expressionAttributeNames[attrName] = key;
        expressionAttributeValues[attrValue] = updates[key];
    });

    if (updates.status === 'active') {
        updateExpression.push('#joined_at = :joined_at');
        expressionAttributeNames['#joined_at'] = 'joined_at';
        expressionAttributeValues[':joined_at'] = new Date().toISOString();
    }

    try {
        const updateExp = `SET ${updateExpression.join(', ')}`;
        log.debug('Updating workspace member in database', { userId, workspaceId, updateExpression: updateExp });
        await dynamo.send(new UpdateCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `WORKSPACE#${workspaceId}`,
                SK: `MEMBER#${userId}`
            },
            UpdateExpression: updateExp,
            ExpressionAttributeNames: expressionAttributeNames,
            ExpressionAttributeValues: expressionAttributeValues
        }));

        return await exports.getWorkspaceMember(workspaceId, userId);
    } catch (error) {
        log.error('database error updating workspace member', { workspaceId, userId, error: error.message, stack: error.stack });
        throw error;
    }
};

/**
 * Get specific workspace member
 */
exports.getWorkspaceMember = async (workspaceId, userId) => {
    // Only use RDS if both IDs look like integers (RDS-native workspace/user)
    const workspaceIsInt = /^\d+$/.test(String(workspaceId));
    const userIsInt = /^\d+$/.test(String(userId));

    if (isRDSConfigured && workspaceIsInt && userIsInt) {
        try {
            const sql = 'SELECT * FROM workspace_members WHERE workspace_id = $1 AND user_id = $2';
            const res = await query(sql, [parseInt(workspaceId, 10), parseInt(userId, 10)]);
            return res.rows[0] || null;
        } catch (error) {
            log.error('RDS error getting workspace member', { workspaceId, userId, error: error.message, stack: error.stack });
            return null;
        }
    }

    // If workspaceId is a UUID (database workspace) OR userId is a UUID (Cognito sub), use database
    // Also try RDS member lookup by cognito_username if we have a UUID userId
    if (isRDSConfigured && workspaceIsInt && !userIsInt) {
        try {
            // Resolve Cognito sub to RDS integer user ID
            const userService = require('./userService');
            const rdsUser = await userService.getUserFromRDS(userId);
            if (rdsUser && rdsUser.id) {
                const sql = 'SELECT * FROM workspace_members WHERE workspace_id = $1 AND user_id = $2';
                const res = await query(sql, [parseInt(workspaceId, 10), rdsUser.id]);
                return res.rows[0] || null;
            }
        } catch (error) {
            log.error('RDS error getting workspace member (uuid user)', { workspaceId, userId, error: error.message, stack: error.stack });
        }
    }

    // database
    const result = await dynamo.send(new GetCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `WORKSPACE#${workspaceId}`,
            SK: `MEMBER#${userId}`
        }
    }));

    return result.Item || null;
};

/**
 * Remove member from workspace
 */
exports.removeWorkspaceMember = async (workspaceId, userId) => {
    // RDS
    if (isRDSConfigured) {
        try {
            await query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [workspaceId, userId]);
            return true;
        } catch (error) {
            log.error('RDS error removing workspace member', { workspaceId, userId, error: error.message, stack: error.stack });
            throw error;
        }
    }

    // database
    await dynamo.send(new DeleteCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `WORKSPACE#${workspaceId}`,
            SK: `MEMBER#${userId}`
        }
    }));

    return true;
};

/**
 * Get pending invitations for a user (by email)
 */
exports.getUserInvitations = async (email) => {
    // RDS
    if (isRDSConfigured) {
        try {
            const sql = `
                SELECT wm.*, w.name as workspace_name, w.avatar_url as workspace_avatar
                FROM workspace_members wm
                INNER JOIN workspaces w ON wm.workspace_id = w.id
                WHERE wm.email = $1 AND wm.status = 'pending'
                ORDER BY wm.invited_at DESC
            `;
            const res = await query(sql, [email]);
            return res.rows;
        } catch (error) {
            log.error('RDS error getting user invitations', { email, error: error.message, stack: error.stack });
            return [];
        }
    }

    // database
    const result = await dynamo.send(new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        FilterExpression: '#status = :status',
        ExpressionAttributeNames: {
            '#status': 'status'
        },
        ExpressionAttributeValues: {
            ':pk': `EMAIL#${email}#INVITATIONS`,
            ':status': 'pending'
        }
    }));

    return result.Items || [];
};

/**
 * Get workspace member by email
 */
exports.getWorkspaceMemberByEmail = async (workspaceId, email) => {
    // RDS
    if (isRDSConfigured) {
        try {
            const sql = 'SELECT * FROM workspace_members WHERE workspace_id = $1 AND email = $2';
            const res = await query(sql, [workspaceId, email]);
            return res.rows[0] || null;
        } catch (error) {
            log.error('RDS error getting workspace member by email', { workspaceId, email, error: error.message, stack: error.stack });
            return null;
        }
    }

    // database
    const result = await dynamo.send(new GetCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `WORKSPACE#${workspaceId}`,
            SK: `MEMBER#${email}`
        }
    }));

    return result.Item || null;
};

/**
 * Remove member from workspace by email
 */
exports.removeWorkspaceMemberByEmail = async (workspaceId, email) => {
    // RDS
    if (isRDSConfigured) {
        try {
            await query('DELETE FROM workspace_members WHERE workspace_id = $1 AND email = $2', [workspaceId, email]);
            return true;
        } catch (error) {
            log.error('RDS error removing workspace member by email', { workspaceId, email, error: error.message, stack: error.stack });
            throw error;
        }
    }

    // database
    await dynamo.send(new DeleteCommand({
        TableName: TABLE_NAME,
        Key: {
            PK: `WORKSPACE#${workspaceId}`,
            SK: `MEMBER#${email}`
        }
    }));

    return true;
};

/**
 * Claim all pending invitations for a newly registered user
 */
exports.claimWorkspaceInvitations = async (userId, email) => {
    const invitations = await exports.getUserInvitations(email);
    const timestamp = new Date().toISOString();

    for (const invitation of invitations) {
        const workspaceId = invitation.workspace_id;

        // RDS
        if (isRDSConfigured) {
            try {
                await query(
                    'UPDATE workspace_members SET user_id = $1, status = $2, joined_at = $3 WHERE workspace_id = $4 AND email = $5',
                    [userId, 'active', timestamp, workspaceId, email]
                );
            } catch (error) {
                log.error('RDS error claiming workspace invitations', { userId, email, workspaceId, error: error.message, stack: error.stack });
            }
            continue;
        }

        // database: Move from MEMBER#email to MEMBER#userId
        // 1. Delete old record
        await dynamo.send(new DeleteCommand({
            TableName: TABLE_NAME,
            Key: {
                PK: `WORKSPACE#${workspaceId}`,
                SK: `MEMBER#${email}`
            }
        }));

        // 2. Create new record
        const newMember = {
            ...invitation,
            SK: `MEMBER#${userId}`,
            GSI1PK: `USER#${userId}#WORKSPACES`,
            user_id: userId,
            status: 'active',
            joined_at: timestamp,
            updated_at: timestamp
        };
        // Remove SK if it was copied from invitation to avoid conflicts
        delete newMember.SK_OLD; // Just in case

        await dynamo.send(new PutCommand({
            TableName: TABLE_NAME,
            Item: newMember
        }));
    }

    return true;
};

// ============================================
// WORKSPACE CREATION LIMITS (Cloud OS v2)
// ============================================

/**
 * Check if a user can create an additional workspace.
 * Rules:
 * - First workspace is always free (any user can create one)
 * - Additional workspaces require an active Enterprise subscription on the first workspace
 * - Free plan is limited to 1 workspace only
 * 
 * @param {number} userId - RDS user ID
 * @returns {Object} { allowed: boolean, current: number, limit: number, reason?: string }
 */
exports.canCreateWorkspaceV2 = async (userId) => {
    if (!userId) {
        return { allowed: false, current: 0, limit: 1, reason: 'User ID is required' };
    }

    try {
        // Count current workspaces owned by this user
        const countResult = await query(
            `SELECT COUNT(*) as total FROM workspaces w
             INNER JOIN workspace_members wm ON w.id = wm.workspace_id
             WHERE wm.user_id = $1 AND wm.role = 'owner'`,
            [userId]
        );
        const currentCount = parseInt(countResult.rows[0]?.total || 0, 10);

        // First workspace is always allowed
        if (currentCount === 0) {
            return { allowed: true, current: 0, limit: 1 };
        }

        // Check if user has an active Enterprise subscription on any owned workspace
        const enterpriseResult = await query(
            `SELECT ws.workspace_id FROM workspace_subscriptions ws
             INNER JOIN workspaces w ON ws.workspace_id = w.id
             INNER JOIN workspace_members wm ON w.id = wm.workspace_id
             WHERE wm.user_id = $1 AND wm.role = 'owner'
               AND ws.status = 'active' AND ws.tier = 'enterprise'
             LIMIT 1`,
            [userId]
        );

        const hasEnterprise = enterpriseResult.rows.length > 0;

        if (!hasEnterprise) {
            // Also check workspace plan column as fallback
            const planResult = await query(
                `SELECT w.id FROM workspaces w
                 INNER JOIN workspace_members wm ON w.id = wm.workspace_id
                 WHERE wm.user_id = $1 AND wm.role = 'owner' AND w.plan = 'enterprise'
                 LIMIT 1`,
                [userId]
            );

            if (planResult.rows.length === 0) {
                return {
                    allowed: false,
                    current: currentCount,
                    limit: 1,
                    reason: 'Free plan is limited to 1 workspace. Upgrade to Enterprise to create additional workspaces.'
                };
            }
        }

        // Enterprise users: allow additional workspaces (1 free + N paid)
        const limit = currentCount + 1; // Can always create one more with Enterprise
        return { allowed: true, current: currentCount, limit };
    } catch (error) {
        log.error('[WorkspaceService] Failed to check workspace creation limit', { userId, error: error.message });
        // Default: allow first workspace, deny additional
        return { allowed: false, current: 0, limit: 1, reason: 'Failed to verify workspace limits' };
    }
};

module.exports = exports;
