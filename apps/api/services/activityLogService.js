// Activity Logging Service for JSON Database
// Tracks all database operations for analytics

const AWS = require('aws-sdk');
const s3 = new AWS.S3();

const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';

/**
 * Get activity log path
 */
const getActivityLogPath = (workspaceId, planType = 'free') => {
    return `workspaces/${planType}/${workspaceId}/database/activity_log.json`;
};

/**
 * Log an activity
 */
const logActivity = async (workspaceId, planType, activity) => {
    const key = getActivityLogPath(workspaceId, planType);

    try {
        // Get existing log
        let log = [];
        try {
            const result = await s3.getObject({ Bucket: BUCKET_NAME, Key: key }).promise();
            log = JSON.parse(result.Body.toString());
        } catch (error) {
            if (error.code !== 'NoSuchKey') throw error;
        }

        // Add new activity
        const newActivity = {
            ...activity,
            timestamp: new Date().toISOString(),
            id: Date.now() + Math.random().toString(36).substr(2, 9)
        };

        log.unshift(newActivity); // Add to beginning

        // Keep only last 1000 activities
        if (log.length > 1000) {
            log = log.slice(0, 1000);
        }

        // Save back
        await s3.putObject({
            Bucket: BUCKET_NAME,
            Key: key,
            Body: JSON.stringify(log, null, 2),
            ContentType: 'application/json',
            ServerSideEncryption: 'AES256'
        }).promise();

        return newActivity;
    } catch (error) {
        console.error('Failed to log activity:', error);
        // Don't throw - logging should not break operations
        return null;
    }
};

/**
 * Get activity log
 */
const getActivityLog = async (workspaceId, planType, options = {}) => {
    const key = getActivityLogPath(workspaceId, planType);
    const limit = options.limit || 50;
    const filter = options.filter || {};

    try {
        const result = await s3.getObject({ Bucket: BUCKET_NAME, Key: key }).promise();
        let log = JSON.parse(result.Body.toString());

        // Apply filters
        if (filter.type) {
            log = log.filter(a => a.type === filter.type);
        }
        if (filter.table) {
            log = log.filter(a => a.table === filter.table);
        }
        if (filter.user) {
            log = log.filter(a => a.user === filter.user);
        }

        // Apply limit
        log = log.slice(0, limit);

        return log;
    } catch (error) {
        if (error.code === 'NoSuchKey') {
            return [];
        }
        throw error;
    }
};

/**
 * Get activity statistics
 */
const getActivityStats = async (workspaceId, planType, days = 7) => {
    const log = await getActivityLog(workspaceId, planType, { limit: 10000 });

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    const recentActivities = log.filter(a => new Date(a.timestamp) > cutoffDate);

    // Calculate stats
    const stats = {
        total_operations: recentActivities.length,
        by_type: {},
        by_table: {},
        by_day: {},
        most_active_tables: []
    };

    recentActivities.forEach(activity => {
        // By type
        stats.by_type[activity.type] = (stats.by_type[activity.type] || 0) + 1;

        // By table
        if (activity.table) {
            stats.by_table[activity.table] = (stats.by_table[activity.table] || 0) + 1;
        }

        // By day
        const day = activity.timestamp.split('T')[0];
        stats.by_day[day] = (stats.by_day[day] || 0) + 1;
    });

    // Most active tables
    stats.most_active_tables = Object.entries(stats.by_table)
        .map(([table, count]) => ({ table, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

    return stats;
};

/**
 * Clear old activities
 */
const clearOldActivities = async (workspaceId, planType, daysToKeep = 30) => {
    const log = await getActivityLog(workspaceId, planType, { limit: 10000 });

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

    const filteredLog = log.filter(a => new Date(a.timestamp) > cutoffDate);

    const key = getActivityLogPath(workspaceId, planType);
    await s3.putObject({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(filteredLog, null, 2),
        ContentType: 'application/json',
        ServerSideEncryption: 'AES256'
    }).promise();

    return {
        removed: log.length - filteredLog.length,
        remaining: filteredLog.length
    };
};

module.exports = {
    logActivity,
    getActivityLog,
    getActivityStats,
    clearOldActivities
};
