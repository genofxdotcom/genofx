const userService = require('../services/userService');
// s3Service removed — upload URLs now use R2 via config/storage.js

exports.getProfile = async (req, res) => {
    try {
        const sub = req.user.sub;
        if (!sub) {
            return res.status(401).json({ message: 'User identification failed. Please re-login.' });
        }

        let email = req.user.email;

        if (!email) {
            const existing = await userService.getUserFromRDS(sub) || await userService.getUserByCognitoUsername(sub);
            email = existing?.email;
        }

        // 1. Get from RDS (using sub ONLY as it is the most reliable unique ID)
        let rdsUser = await userService.getUserFromRDS(sub);

        // 2. Get from legacy user store (fallback)
        let legacyUser = await userService.getUserByCognitoUsername(sub);

        // 3. If not found in primary stores, check legacy email fallback once
        if (!rdsUser && !legacyUser && email) {
            legacyUser = await userService.getUserByEmail(email);
        }

        // 4. Create/Sync if missing
        if (!rdsUser && !legacyUser) {
            const newUser = {
                cognito_username: sub,
                email: email,
                username: req.user.preferred_username || (email ? email.split('@')[0] : 'user'),
                email_verified: req.user.email_verified === 'true' || req.user.email_verified === true,
                auth_provider: req.user.identities ? 'social' : 'email',
                is_social: !!req.user.identities
            };
            rdsUser = await userService.syncUserToRDS(newUser);
            await userService.createUser(newUser);
        } else if (!rdsUser && legacyUser) {
            rdsUser = await userService.syncUserToRDS({
                cognito_username: legacyUser.cognito_username || sub,
                email: legacyUser.email,
                username: legacyUser.username,
                full_name: legacyUser.full_name,
                company: legacyUser.company,
                bio: legacyUser.bio,
                website: legacyUser.website,
                avatar_url: legacyUser.avatar_url,
                email_verified: legacyUser.email_verified,
                auth_provider: legacyUser.auth_provider,
                is_social: legacyUser.is_social
            });
        }

        // 5. Get user settings
        const settings = await userService.getUserSettings(sub);

        const mfaEnabled = !!rdsUser?.two_factor_enabled;

        // Generate Gravatar URL from email MD5
        const crypto = require('crypto');
        const userEmail = (rdsUser?.email || email || '').trim().toLowerCase();
        const gravatarHash = crypto.createHash('md5').update(userEmail).digest('hex');
        const gravatarUrl = `https://www.gravatar.com/avatar/${gravatarHash}?s=200&d=identicon`;

        res.json({
            user: {
                id: rdsUser?.id || null,
                email: rdsUser?.email || email,
                username: rdsUser?.username || (email ? email.split('@')[0] : 'user'),
                full_name: rdsUser?.full_name || '',
                bio: rdsUser?.bio || '',
                company: rdsUser?.company || '',
                website: rdsUser?.website || '',
                avatar_url: rdsUser?.avatar_url || gravatarUrl,
                gravatar_url: gravatarUrl,
                phone_number: rdsUser?.phone_number || '',
                workspace_avatar_url: rdsUser?.workspace_avatar_url || '',
                email_verified: !!rdsUser?.email_verified,
                auth_provider: rdsUser?.auth_provider || legacyUser?.auth_provider || (req.user.identities ? 'social' : 'email'),
                is_social: !!(rdsUser?.is_social || legacyUser?.is_social || req.user.identities),
                has_password: rdsUser?.has_password ?? legacyUser?.has_password ?? !req.user.identities,
                mfa_enabled: mfaEnabled,
                plan: rdsUser?.plan || 'free',
                created_at: rdsUser?.created_at || new Date().toISOString()
            },
            settings
        });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.getUploadUrl = async (req, res) => {
    try {
        const userId = req.user.sub;
        const { fileType, type } = req.query;

        if (!fileType) {
            return res.status(400).json({ message: 'fileType is required' });
        }

        const folder = type === 'workspace' ? 'workspace-avatars' : 'avatars';
        const extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
        const ext = extMap[fileType] || 'jpg';
        const key = `${folder}/${userId}/${Date.now()}.${ext}`;

        const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
        const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
        const { storageClient, BUCKETS } = require('../config/storage');

        const command = new PutObjectCommand({
            Bucket: BUCKETS.storage,
            Key: key,
            ContentType: fileType,
        });

        const uploadUrl = await getSignedUrl(storageClient, command, { expiresIn: 900 });
        const publicUrl = `/api/avatar/${encodeURIComponent(key)}`;

        res.json({ uploadUrl, publicUrl });
    } catch (error) {
        console.error('Error generating upload URL:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.updateProfile = async (req, res) => {
    const { username, full_name, bio, company, website, avatar_url, banner_url, location, phone_number, workspace_avatar_url, email: bodyEmail } = req.body;
    try {
        const userId = req.user.sub;
        const tokenEmail = req.user.email;

        // Use email from token, then body, then existing record
        let email = tokenEmail || bodyEmail;
        if (!email) {
            const existingUser = await userService.getUserFromRDS(userId) ||
                await userService.getUserByCognitoUsername(userId);
            email = existingUser?.email;
        }

        if (bodyEmail && email && String(bodyEmail).trim().toLowerCase() !== String(email).trim().toLowerCase()) {
            return res.status(400).json({
                message: 'Email updates must be completed from Security settings with password and email verification.',
                field: 'email'
            });
        }

        // Check if username is being changed and if the new username is already taken
        if (username) {
            const currentUser = await userService.getUserFromRDS(userId) ||
                await userService.getUserByCognitoUsername(userId);

            // Only validate if username is different from current
            if (currentUser && username !== currentUser.username) {
                const existingUserWithUsername = await userService.getUserByUsername(username);
                if (existingUserWithUsername) {
                    return res.status(400).json({
                        message: 'This username is already taken. Please choose another one.',
                        field: 'username'
                    });
                }
            }
        }

        // Update RDS
        const updatedUser = await userService.syncUserToRDS({
            cognito_username: userId,
            email,
            username,
            full_name,
            bio,
            company,
            website,
            avatar_url,
            banner_url,
            location,
            phone_number,
            workspace_avatar_url
        });

        // Sync to legacy user store for compatibility
        await userService.updateUser(userId, {
            email,
            username,
            full_name,
            company,
            bio,
            website,
            avatar_url,
            phone_number,
            workspace_avatar_url
        });

        res.json({
            message: 'Profile updated successfully',
            user: updatedUser
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.updateSettings = async (req, res) => {
    try {
        const userId = req.user.sub;
        const settings = req.body;

        const updatedSettings = await userService.updateUserSettings(userId, settings);

        res.json({
            message: 'Settings updated successfully',
            settings: updatedSettings
        });
    } catch (error) {
        console.error('Update settings error:', error);
        res.status(500).json({ message: 'Server error' });
    }
};


exports.searchUsers = async (req, res) => {
    try {
        const { q } = req.query;
        console.log('[searchUsers] Query term:', q);

        if (!q || q.length < 2) {
            console.log('[searchUsers] Query too short, returning empty');
            return res.json([]);
        }

        let userId = -1;
        // Get the current user's RDS ID to exclude from results
        if (req.user && req.user.sub) {
            const user = await userService.getUserFromRDS(req.user.sub);
            userId = user ? user.id : -1;
            console.log('[searchUsers] Excluding user ID:', userId);
        }

        const users = await userService.searchUsers(q, userId);
        console.log('[searchUsers] Found', users.length, 'results');

        res.json(users);
    } catch (error) {
        console.error('Search users error:', error);
        res.status(500).json({ message: 'Server error' });
    }
};
