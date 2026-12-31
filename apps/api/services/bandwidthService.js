/**
 * Bandwidth Tracking Service
 * Tracks public URL bandwidth usage per workspace with monthly limits
 */

const dynamoService = require('./dynamoService');

const TABLE_BANDWIDTH = 'genofx-bandwidth-usage';

// Default Bandwidth Limits
const BANDWIDTH_LIMITS = {
    free: 300 * 1024 * 1024, // 300 MB for free tier
    pro: 10 * 1024 * 1024 * 1024, // 10 GB for pro tier
    enterprise: 100 * 1024 * 1024 * 1024 // 100 GB for enterprise
};

// Default URL validation time (in seconds)
const DEFAULT_URL_EXPIRY = {
    free: 3600, // 1 hour for free tier
    pro: 86400 * 7, // 7 days for pro tier
    enterprise: 86400 * 30 // 30 days for enterprise
};

const bandwidthService = {
    /**
     * Get current month's bandwidth usage for a workspace
     */
    getUsage: async (workspaceId, plan = 'free') => {
        const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
        const key = `${workspaceId}#${currentMonth}`;

        const result = await dynamoService.get(TABLE_BANDWIDTH, { usageId: key });
        const usage = result.Item || { usageId: key, workspaceId, month: currentMonth };

        const limit = BANDWIDTH_LIMITS[plan] || BANDWIDTH_LIMITS.free;
        const used = usage.bytes_transferred || 0;

        return {
            used,
            limit,
            remaining: Math.max(0, limit - used),
            percentage: Math.min(100, (used / limit) * 100),
            month: currentMonth,
            plan
        };
    },

    /**
     * Track bandwidth usage for a public URL access
     */
    trackUsage: async (workspaceId, bytesTransferred, metadata = {}) => {
        const currentMonth = new Date().toISOString().slice(0, 7);
        const key = `${workspaceId}#${currentMonth}`;

        try {
            // Update workspace-level usage
            await dynamoService.update({
                TableName: TABLE_BANDWIDTH,
                Key: { usageId: key },
                UpdateExpression: `
                    SET bytes_transferred = if_not_exists(bytes_transferred, :start) + :bytes,
                        request_count = if_not_exists(request_count, :start) + :one,
                        workspaceId = :workspaceId,
                        #month = :month,
                        lastAccessedAt = :now,
                        updatedAt = :now
                `,
                ExpressionAttributeNames: {
                    '#month': 'month'
                },
                ExpressionAttributeValues: {
                    ':bytes': bytesTransferred,
                    ':one': 1,
                    ':start': 0,
                    ':workspaceId': workspaceId,
                    ':month': currentMonth,
                    ':now': new Date().toISOString()
                },
                ReturnValues: 'ALL_NEW'
            });

            // Track per-page usage if frameId is provided
            if (metadata.frameId) {
                const pageKey = `${workspaceId}#${currentMonth}#page#${metadata.frameId}`;
                await dynamoService.update({
                    TableName: TABLE_BANDWIDTH,
                    Key: { usageId: pageKey },
                    UpdateExpression: `
                        SET bytes_transferred = if_not_exists(bytes_transferred, :start) + :bytes,
                            request_count = if_not_exists(request_count, :start) + :one,
                            workspaceId = :workspaceId,
                            frameId = :frameId,
                            frameTitle = :frameTitle,
                            #month = :month,
                            lastAccessedAt = :now,
                            updatedAt = :now
                    `,
                    ExpressionAttributeNames: {
                        '#month': 'month'
                    },
                    ExpressionAttributeValues: {
                        ':bytes': bytesTransferred,
                        ':one': 1,
                        ':start': 0,
                        ':workspaceId': workspaceId,
                        ':frameId': metadata.frameId,
                        ':frameTitle': metadata.frameTitle || 'Untitled Page',
                        ':month': currentMonth,
                        ':now': new Date().toISOString()
                    },
                    ReturnValues: 'ALL_NEW'
                });
            }

            return true;
        } catch (error) {
            console.error('[BandwidthService] Failed to track usage:', error);
            return false;
        }
    },

    /**
     * Check if workspace has available bandwidth
     */
    checkAvailability: async (workspaceId, requiredBytes, plan = 'free') => {
        const usage = await bandwidthService.getUsage(workspaceId, plan);
        
        if (usage.used + requiredBytes > usage.limit) {
            throw new Error(`Bandwidth limit exceeded. Used: ${formatBytes(usage.used)}/${formatBytes(usage.limit)} this month.`);
        }
        
        return true;
    },

    /**
     * Get bandwidth history for multiple months
     */
    getHistory: async (workspaceId, months = 6) => {
        const history = [];
        const now = new Date();

        for (let i = 0; i < months; i++) {
            const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const monthKey = date.toISOString().slice(0, 7);
            const key = `${workspaceId}#${monthKey}`;

            const result = await dynamoService.get(TABLE_BANDWIDTH, { usageId: key });
            const usage = result.Item || { 
                month: monthKey, 
                bytes_transferred: 0, 
                request_count: 0 
            };

            history.push({
                month: monthKey,
                bytesTransferred: usage.bytes_transferred || 0,
                requestCount: usage.request_count || 0,
                formattedBytes: formatBytes(usage.bytes_transferred || 0)
            });
        }

        return history.reverse(); // Oldest to newest
    },

    /**
     * Get URL expiry time based on plan
     */
    getUrlExpiry: (plan = 'free', customExpiry = null) => {
        // If custom expiry provided and within plan limits, use it
        if (customExpiry !== null) {
            const maxExpiry = DEFAULT_URL_EXPIRY[plan] || DEFAULT_URL_EXPIRY.free;
            return Math.min(customExpiry, maxExpiry);
        }
        return DEFAULT_URL_EXPIRY[plan] || DEFAULT_URL_EXPIRY.free;
    },

    /**
     * Get bandwidth limits for all plans
     */
    getLimits: () => {
        return {
            free: {
                bandwidth: BANDWIDTH_LIMITS.free,
                urlExpiry: DEFAULT_URL_EXPIRY.free,
                customDomain: false,
                formatted: formatBytes(BANDWIDTH_LIMITS.free)
            },
            pro: {
                bandwidth: BANDWIDTH_LIMITS.pro,
                urlExpiry: DEFAULT_URL_EXPIRY.pro,
                customDomain: true,
                formatted: formatBytes(BANDWIDTH_LIMITS.pro)
            },
            enterprise: {
                bandwidth: BANDWIDTH_LIMITS.enterprise,
                urlExpiry: DEFAULT_URL_EXPIRY.enterprise,
                customDomain: true,
                formatted: formatBytes(BANDWIDTH_LIMITS.enterprise)
            }
        };
    },

    /**
     * Get top consuming public pages for current month
     */
    getTopPages: async (workspaceId, limit = 10) => {
        const currentMonth = new Date().toISOString().slice(0, 7);
        
        try {
            // Query for all page-level bandwidth entries for this workspace/month
            const result = await dynamoService.query({
                TableName: TABLE_BANDWIDTH,
                FilterExpression: 'begins_with(usageId, :prefix) AND attribute_exists(frameId)',
                ExpressionAttributeValues: {
                    ':prefix': `${workspaceId}#${currentMonth}#page#`
                }
            });

            const pages = (result.Items || [])
                .map(item => ({
                    frameId: item.frameId,
                    title: item.frameTitle || 'Untitled Page',
                    bytes: item.bytes_transferred || 0,
                    requests: item.request_count || 0,
                    lastAccessed: item.lastAccessedAt,
                    formattedBytes: formatBytes(item.bytes_transferred || 0)
                }))
                .sort((a, b) => b.bytes - a.bytes)
                .slice(0, limit);

            return pages;
        } catch (error) {
            console.error('[BandwidthService] Failed to get top pages:', error);
            return [];
        }
    }
};

/**
 * Format bytes to human-readable string
 */
function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
}

module.exports = bandwidthService;
