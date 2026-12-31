const { dynamo, TABLE_NAME, query } = require('../config/db');
const { PutCommand, QueryCommand, UpdateCommand, GetCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');

const isRDSConfigured = !!process.env.RDS_HOST;

// --- RDS (PostgreSQL) Operations ---

exports.initRDSTables = async () => {
    if (!isRDSConfigured) {
        console.warn('RDS is not configured (RDS_HOST not set). Skipping table initialization.');
        return;
    }
    try {
        const createUsersTable = `
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                cognito_username VARCHAR(255) UNIQUE NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                username VARCHAR(255),
                full_name VARCHAR(255),
                bio TEXT,
                company VARCHAR(255),
                website VARCHAR(255),
                avatar_url TEXT,
                phone_number VARCHAR(50),
                workspace_avatar_url TEXT,
                email_verified BOOLEAN DEFAULT FALSE,
                auth_provider VARCHAR(50) DEFAULT 'email',
                is_social BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;
        const createWorkspacesTable = `
            CREATE TABLE IF NOT EXISTS workspaces (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                owner_id INTEGER REFERENCES users(id),
                avatar_url TEXT,
                plan VARCHAR(50) DEFAULT 'free',
                settings JSONB DEFAULT '{}',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;
        const createWorkspaceMembersTable = `
            CREATE TABLE IF NOT EXISTS workspace_members (
                id SERIAL PRIMARY KEY,
                workspace_id INTEGER REFERENCES workspaces(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                role VARCHAR(50) DEFAULT 'member',
                mcp_access BOOLEAN DEFAULT FALSE,
                joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(workspace_id, user_id)
            );
        `;
        await query(createUsersTable);
        const addColumnsSql = `
            DO $$ 
            BEGIN 
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='auth_provider') THEN
                    ALTER TABLE users ADD COLUMN auth_provider VARCHAR(50) DEFAULT 'email';
                END IF;
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='users' AND column_name='is_social') THEN
                    ALTER TABLE users ADD COLUMN is_social BOOLEAN DEFAULT FALSE;
                END IF;
            END $$;
        `;
        await query(addColumnsSql);
        await query(createWorkspacesTable);
        await query(createWorkspaceMembersTable);
    } catch (error) {
        console.error('Failed to initialize RDS tables:', error.message);
    }
};

/**
 * Get user by email
 */
exports.getUserByEmail = async (email) => {
    // RDS
    if (isRDSConfigured) {
        try {
            const res = await query('SELECT * FROM users WHERE email = $1', [email]);
            if (res.rows[0]) return res.rows[0];
        } catch (error) {
            console.error('RDS Error (getUserByEmail):', error.message);
        }
    }

    // database
    try {
        const result = await dynamo.send(new QueryCommand({
            TableName: TABLE_NAME,
            IndexName: 'EmailIndex',
            KeyConditionExpression: 'email = :email',
            ExpressionAttributeValues: {
                ':email': email
            }
        }));

        if (result.Items && result.Items.length > 0) {
            return result.Items[0];
        }
    } catch (error) {
        console.error('database Error (getUserByEmail):', error.message);
    }

    return null;
};

/**
 * Get user by username
 */
exports.getUserByUsername = async (username) => {
    // RDS
    if (isRDSConfigured) {
        try {
            const res = await query('SELECT * FROM users WHERE username = $1', [username]);
            if (res.rows[0]) return res.rows[0];
        } catch (error) {
            console.error('RDS Error (getUserByUsername):', error.message);
        }
    }

    // database (Scan - caution: expensive)
    try {
        const params = {
            TableName: TABLE_NAME,
            FilterExpression: 'username = :username',
            ExpressionAttributeValues: {
                ':username': username
            }
        };
        // Use scan since we don't have a username index
        const command = new (require('@aws-sdk/lib-dynamodb').ScanCommand)(params);
        const result = await dynamo.send(command);

        if (result.Items && result.Items.length > 0) {
            return result.Items[0];
        }
    } catch (error) {
        console.error('database Error (getUserByUsername):', error.message);
    }

    return null;
};

/**
 * Generate a unique username by appending numbers if the base username is taken
 * @param {string} baseUsername - The base username to start with (e.g., email prefix)
 * @returns {Promise<string>} A unique username
 */
exports.generateUniqueUsername = async (baseUsername) => {
    // Preserve email local-part semantics while keeping usernames safe
    // - normalize separators to underscores
    // - keep alphanumeric + underscore only
    let sanitized = String(baseUsername || '')
        .toLowerCase()
        .replace(/[.\-\s]+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    if (!sanitized) sanitized = 'user';

    // Check if base username is available
    let existingUser = await exports.getUserByUsername(sanitized);
    if (!existingUser) {
        return sanitized;
    }

    // Append numbers until we find an available username
    let counter = 1;
    let candidateUsername = `${sanitized}_${counter}`;

    while (await exports.getUserByUsername(candidateUsername)) {
        counter++;
        candidateUsername = `${sanitized}_${counter}`;

        // Safety limit to prevent infinite loop
        if (counter > 9999) {
            // Use timestamp as fallback
            candidateUsername = `${sanitized}${Date.now()}`;
            break;
        }
    }

    return candidateUsername;
};

exports.getUserFromRDS = async (cognitoUsername) => {
    if (!isRDSConfigured) return null;
    try {
        const res = await query('SELECT * FROM users WHERE cognito_username = $1', [cognitoUsername]);
        return res.rows[0] || null;
    } catch (error) {
        console.error('RDS Error (getUserFromRDS):', error.message);
        return null;
    }
};

exports.syncUserToRDS = async (userData) => {
    if (!isRDSConfigured) return userData;
    const { cognito_username, email, username, full_name, bio, company, website, avatar_url, phone_number, workspace_avatar_url, email_verified, auth_provider, is_social } = userData;
    // Keep handle in sync with username so community posts show the right @handle
    const handle = username || null;
    try {
        const sql = `
            INSERT INTO users (cognito_username, email, username, full_name, bio, company, website, avatar_url, phone_number, workspace_avatar_url, email_verified, auth_provider, is_social, handle)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            ON CONFLICT (cognito_username) DO UPDATE SET
                email = EXCLUDED.email,
                username = EXCLUDED.username,
                full_name = EXCLUDED.full_name,
                bio = EXCLUDED.bio,
                company = EXCLUDED.company,
                website = EXCLUDED.website,
                avatar_url = EXCLUDED.avatar_url,
                phone_number = EXCLUDED.phone_number,
                workspace_avatar_url = EXCLUDED.workspace_avatar_url,
                email_verified = EXCLUDED.email_verified,
                auth_provider = COALESCE(EXCLUDED.auth_provider, users.auth_provider),
                is_social = COALESCE(EXCLUDED.is_social, users.is_social),
                handle = COALESCE(EXCLUDED.handle, users.handle),
                updated_at = CURRENT_TIMESTAMP
            RETURNING *;
        `;
        const res = await query(sql, [cognito_username, email, username, full_name, bio, company, website, avatar_url, phone_number, workspace_avatar_url, email_verified, auth_provider || 'email', is_social || false, handle]);
        return res.rows[0];
    } catch (error) {
        console.error('RDS Error (syncUserToRDS):', error.message);

        // CRITICAL FIX: Handle "Zombie Accounts" (User exists but has wrong/missing Cognito ID)
        // If INSERT failed (likely unique constraint on email/username), find them and link them.
        try {
            console.log(`[Sync Fallback] Looking for existing user by email: ${email}`);
            const existingRes = await query('SELECT * FROM users WHERE email = $1', [email]);

            if (existingRes.rows.length > 0) {
                const existingUser = existingRes.rows[0];
                console.log(`[Sync Fallback] Found orphan user ID: ${existingUser.id}. Linking to Cognito Sub: ${cognito_username}`);

                // Update the orphan user with the new Cognito Sub
                const updateRes = await query(
                    'UPDATE users SET cognito_username = $1, last_login_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
                    [cognito_username, existingUser.id]
                );
                return updateRes.rows[0];
            }
        } catch (linkError) {
            console.error('[Sync Fallback] Linking failed:', linkError.message);
        }

        return userData; // Last resort (still no ID, but prevents crash)
    }
};

exports.searchUsers = async (queryTerm, excludeUserId) => {
    if (!isRDSConfigured) return [];
    try {
        const sql = `
            SELECT id, username, full_name, email, avatar_url, company 
            FROM users 
            WHERE (
                username ILIKE $1 OR 
                full_name ILIKE $1 OR 
                email ILIKE $1
            )
            AND id != $2
            LIMIT 10;
        `;
        const res = await query(sql, [`%${queryTerm}%`, excludeUserId]);
        // Also look for exact match by cognito_username if needed, but usually redundant for search
        return res.rows;
    } catch (error) {
        console.error('RDS Error (searchUsers):', error.message);
        return [];
    }
};

// --- Workspace Operations ---

exports.getUserWorkspaces = async (cognitoUsername) => {
    if (!isRDSConfigured) return [];
    try {
        const user = await exports.getUserFromRDS(cognitoUsername);
        if (!user) return [];

        const sql = `
            SELECT w.* FROM workspaces w
            LEFT JOIN workspace_members wm ON w.id = wm.workspace_id
            WHERE w.owner_id = $1 OR wm.user_id = $1
            ORDER BY w.created_at ASC;
        `;
        const res = await query(sql, [user.id]);
        return res.rows;
    } catch (error) {
        console.error('RDS Error (getUserWorkspaces):', error.message);
        return [];
    }
};

exports.createWorkspace = async (cognitoUsername, name) => {
    if (!isRDSConfigured) return { id: Date.now(), name };
    try {
        const user = await exports.getUserFromRDS(cognitoUsername);
        if (!user) throw new Error('User not found');

        const res = await query(
            'INSERT INTO workspaces (name, owner_id) VALUES ($1, $2) RETURNING *',
            [name, user.id]
        );
        return res.rows[0];
    } catch (error) {
        console.error('RDS Error (createWorkspace):', error.message);
        throw error;
    }
};

exports.getUserById = async (id) => {
    // If RDS - check if it looks like a number
    if (isRDSConfigured && (typeof id === 'number' || (!isNaN(id) && !id.toString().startsWith('us-')))) {
        try {
            const res = await query('SELECT * FROM users WHERE id = $1', [id]);
            if (res.rows[0]) return res.rows[0];
        } catch (error) {
            console.error('RDS Error (getUserById):', error.message);
        }
    }

    // If database (id matches cognito_username/sub)
    // or if we passed a UUID to this function
    const params = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${id}`,
            SK: 'METADATA',
        },
    };
    try {
        const result = await dynamo.send(new GetCommand(params));
        if (result.Item) return result.Item;
    } catch (error) {
        // Ignore, might be RDS user queried in Dynamo
    }

    return null;
};

exports.deleteWorkspace = async (cognitoUsername, workspaceId) => {
    if (!isRDSConfigured) return;
    try {
        const user = await exports.getUserFromRDS(cognitoUsername);
        if (!user) throw new Error('User not found');

        // Only owner can delete
        await query('DELETE FROM workspaces WHERE id = $1 AND owner_id = $2', [workspaceId, user.id]);
    } catch (error) {
        console.error('RDS Error (deleteWorkspace):', error.message);
        throw error;
    }
};

exports.getWorkspaceMembers = async (workspaceId) => {
    if (!isRDSConfigured) return [];
    try {
        const sql = `
            SELECT u.id, u.username, u.full_name, u.email, wm.role, wm.mcp_access, wm.joined_at
            FROM users u
            JOIN workspace_members wm ON u.id = wm.user_id
            WHERE wm.workspace_id = $1;
        `;
        const res = await query(sql, [workspaceId]);
        return res.rows;
    } catch (error) {
        console.error('RDS Error (getWorkspaceMembers):', error.message);
        return [];
    }
};

exports.addWorkspaceMember = async (workspaceId, email, role = 'member', mcp_access = false) => {
    if (!isRDSConfigured) return;
    try {
        const userRes = await query('SELECT id FROM users WHERE email = $1', [email]);
        if (userRes.rows.length === 0) throw new Error('User not found with this email');

        const userId = userRes.rows[0].id;
        await query(
            'INSERT INTO workspace_members (workspace_id, user_id, role, mcp_access) VALUES ($1, $2, $3, $4) ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role, mcp_access = EXCLUDED.mcp_access',
            [workspaceId, userId, role, mcp_access]
        );
    } catch (error) {
        console.error('RDS Error (addWorkspaceMember):', error.message);
        throw error;
    }
};

exports.updateWorkspaceMember = async (workspaceId, userId, updates) => {
    if (!isRDSConfigured) return;
    const { role, mcp_access } = updates;
    try {
        await query(
            'UPDATE workspace_members SET role = COALESCE($1, role), mcp_access = COALESCE($2, mcp_access) WHERE workspace_id = $3 AND user_id = $4',
            [role, mcp_access, workspaceId, userId]
        );
    } catch (error) {
        console.error('RDS Error (updateWorkspaceMember):', error.message);
        throw error;
    }
};

exports.updateWorkspace = async (workspaceId, updates) => {
    if (!isRDSConfigured) return;
    const { name, avatar_url, plan, settings } = updates;
    try {
        const sql = `
            UPDATE workspaces SET 
                name = COALESCE($1, name),
                avatar_url = COALESCE($2, avatar_url),
                plan = COALESCE($3, plan),
                settings = COALESCE($4, settings),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $5
            RETURNING *;
        `;
        const res = await query(sql, [name, avatar_url, plan, settings ? JSON.stringify(settings) : null, workspaceId]);
        return res.rows[0];
    } catch (error) {
        console.error('RDS Error (updateWorkspace):', error.message);
        throw error;
    }
};

exports.getWorkspaceById = async (workspaceId) => {
    if (!isRDSConfigured) return null;
    try {
        const res = await query('SELECT * FROM workspaces WHERE id = $1', [workspaceId]);
        return res.rows[0] || null;
    } catch (error) {
        console.error('RDS Error (getWorkspaceById):', error.message);
        return null;
    }
};

exports.removeWorkspaceMember = async (workspaceId, userId) => {
    if (!isRDSConfigured) return;
    try {
        await query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [workspaceId, userId]);
    } catch (error) {
        console.error('RDS Error (removeWorkspaceMember):', error.message);
        throw error;
    }
};

// --- database Operations (Settings & Metadata) ---

exports.getUserSettings = async (cognitoUsername) => {
    const params = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${cognitoUsername}`,
            SK: 'SETTINGS',
        },
    };
    const result = await dynamo.send(new GetCommand(params));
    return result.Item || {};
};

exports.updateUserSettings = async (cognitoUsername, settings) => {
    const updateKeys = Object.keys(settings);
    if (updateKeys.length === 0) return await exports.getUserSettings(cognitoUsername);

    const updateExpression = 'SET ' + updateKeys.map((key, i) => `#key${i} = :val${i}`).join(', ') + ', #updatedAt = :updatedAt';
    const expressionAttributeNames = updateKeys.reduce((acc, key, i) => ({ ...acc, [`#key${i}`]: key }), { '#updatedAt': 'updated_at' });
    const expressionAttributeValues = updateKeys.reduce((acc, key, i) => ({ ...acc, [`:val${i}`]: settings[key] }), { ':updatedAt': new Date().toISOString() });

    const params = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${cognitoUsername}`,
            SK: 'SETTINGS',
        },
        UpdateExpression: updateExpression,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        ReturnValues: 'ALL_NEW',
    };

    const result = await dynamo.send(new UpdateCommand(params));
    return result.Attributes;
};

// --- Legacy database User Operations (Keep for compatibility) ---

exports.getUserBySub = async (sub) => {
    const params = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${sub}`,
            SK: 'METADATA',
        },
    };
    const result = await dynamo.send(new GetCommand(params));
    return result.Item || null;
};

// Keep for compatibility but alias to getUserBySub
exports.getUserByCognitoUsername = exports.getUserBySub;

exports.getUserByEmail = async (email) => {
    // 1. Try RDS if configured
    if (isRDSConfigured) {
        try {
            const res = await query('SELECT * FROM users WHERE email = $1', [email]);
            if (res.rows.length > 0) return res.rows[0];
        } catch (error) {
            console.error('RDS Error (getUserByEmail):', error.message);
        }
    }

    // 2. Fallback to database
    const params = {
        TableName: TABLE_NAME,
        IndexName: 'EmailIndex',
        KeyConditionExpression: 'email = :email',
        ExpressionAttributeValues: {
            ':email': email,
        },
    };
    const result = await dynamo.send(new QueryCommand(params));
    return result.Items && result.Items.length > 0 ? result.Items[0] : null;
};

exports.createUser = async (userData) => {
    const { sub, cognito_username, email, username, full_name, bio, company, website, avatar_url, email_verified, auth_provider, is_social } = userData;
    // Use sub (unique AWS ID) as the primary identifier if provided, otherwise fallback to cognito_username
    const userId = sub || cognito_username;
    const params = {
        TableName: TABLE_NAME,
        Item: {
            PK: `USER#${userId}`,
            SK: 'METADATA',
            cognito_username: userId,
            sub: sub || userId,
            email,
            username,
            full_name: full_name || '',
            bio: bio || '',
            company: company || '',
            website: website || '',
            avatar_url: avatar_url || '',
            email_verified: !!email_verified,
            auth_provider: auth_provider || 'email',
            is_social: !!is_social,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        },
    };
    await dynamo.send(new PutCommand(params));

    // CRITICAL: Sync to RDS immediately to prevent consistency issues with workspace creation
    // This fixes the bug where users existed in database but not RDS
    await exports.syncUserToRDS(params.Item);

    return params.Item;
};

exports.updateUser = async (cognito_username, updates) => {
    const updateKeys = Object.keys(updates).filter(key => updates[key] !== undefined);
    if (updateKeys.length === 0) return;

    // 1. Update RDS if configured
    if (isRDSConfigured) {
        try {
            const setClause = updateKeys.map((key, i) => `${key} = $${i + 1}`).join(', ');
            const values = updateKeys.map(key => updates[key]);
            values.push(cognito_username);
            const sql = `UPDATE users SET ${setClause}, updated_at = CURRENT_TIMESTAMP WHERE cognito_username = $${values.length} RETURNING *`;
            await query(sql, values);
        } catch (error) {
            console.error('RDS Error (updateUser):', error.message);
        }
    }

    // 2. Update database
    const updateExpression = 'set ' + updateKeys.map((key, i) => `#key${i} = :val${i}`).join(', ') + ', #updatedAt = :updatedAt';
    const expressionAttributeNames = updateKeys.reduce((acc, key, i) => ({ ...acc, [`#key${i}`]: key }), { '#updatedAt': 'updated_at' });
    const expressionAttributeValues = updateKeys.reduce((acc, key, i) => ({ ...acc, [`:val${i}`]: updates[key] }), { ':updatedAt': new Date().toISOString() });

    const params = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${cognito_username}`,
            SK: 'METADATA',
        },
        UpdateExpression: updateExpression,
        ExpressionAttributeNames: expressionAttributeNames,
        ExpressionAttributeValues: expressionAttributeValues,
        ReturnValues: 'ALL_NEW',
    };
    const result = await dynamo.send(new UpdateCommand(params));
    return result.Attributes;
};

exports.deleteUser = async (cognito_username) => {
    // 1. Delete from RDS if configured
    if (isRDSConfigured) {
        try {
            const user = await exports.getUserFromRDS(cognito_username);
            if (user) {
                // Delete workspaces owned by user (cascade might handle members, but workspaces need explicit delete or cascade)
                await query('DELETE FROM workspaces WHERE owner_id = $1', [user.id]);
                await query('DELETE FROM users WHERE id = $1', [user.id]);
            }
        } catch (error) {
            console.error('RDS Error (deleteUser):', error.message);
        }
    }

    // 3. Delete from database
    const metadataParams = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${cognito_username}`,
            SK: 'METADATA',
        },
    };
    const settingsParams = {
        TableName: TABLE_NAME,
        Key: {
            PK: `USER#${cognito_username}`,
            SK: 'SETTINGS',
        },
    };

    try {
        await dynamo.send(new DeleteCommand(metadataParams));
        await dynamo.send(new DeleteCommand(settingsParams));
    } catch (dbError) {
        console.error('database Error (deleteUser):', dbError.message);
    }
};

/**
 * Get user from RDS by cognito_username (sub)
 */
exports.getUserFromRDS = async (cognito_username) => {
    if (!isRDSConfigured) return null;
    try {
        const res = await query('SELECT * FROM users WHERE cognito_username = $1', [cognito_username]);
        return res.rows[0] || null;
    } catch (error) {
        console.error('RDS Error (getUserFromRDS):', error.message);
        return null;
    }
};

/**
 * Search users by username, full_name, or email (for invitations)
 */
exports.searchUsers = async (queryTerm, excludeUserId) => {
    console.log('[userService.searchUsers] isRDSConfigured:', isRDSConfigured);
    console.log('[userService.searchUsers] Query:', queryTerm, 'Exclude ID:', excludeUserId);

    if (!isRDSConfigured) {
        console.log('[userService.searchUsers] RDS not configured, returning empty');
        return [];
    }
    try {
        const sql = `
            SELECT id, username, full_name, email, avatar_url, company 
            FROM users 
            WHERE (
                username ILIKE $1 OR 
                full_name ILIKE $1 OR 
                email ILIKE $1
            )
            AND id != $2
            LIMIT 10;
        `;
        console.log('[userService.searchUsers] Executing query...');
        const res = await query(sql, [`%${queryTerm}%`, excludeUserId || -1]);
        console.log('[userService.searchUsers] Query returned', res.rows.length, 'rows');
        return res.rows;
    } catch (error) {
        console.error('RDS Error (searchUsers):', error.message);
        return [];
    }
};
