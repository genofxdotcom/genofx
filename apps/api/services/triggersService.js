/**
 * Triggers Service
 * 
 * Manages trigger definitions that link workflows to events (webhooks, polls).
 * Table: genofx-triggers
 * 
 * Schema:
 * - PK: workspaceId
 * - SK: triggerId (uuid)
 * - workflowId: The workflow to execute
 * - appId: The source app (e.g., "slack", "gmail")
 * - eventType: The event name (e.g., "message.received", "new_email")
 * - triggerType: "webhook" | "poll"
 * - config: App-specific config (channel ID, filters, etc.)
 * - lastPollTime: For polling triggers, tracks last check time
 * - status: "active" | "paused"
 */

const dynamoService = require('./dynamoService');
const { v4: uuidv4 } = require('uuid');

const TABLE_TRIGGERS = 'genofx-triggers';

const triggersService = {
    /**
     * Create a new trigger
     * @param {string} workspaceId
     * @param {object} triggerData - { workflowId, appId, eventType, triggerType, config }
     */
    createTrigger: async (workspaceId, triggerData) => {
        const { workflowId, appId, eventType, triggerType, config } = triggerData;

        const triggerId = uuidv4();
        const now = new Date().toISOString();

        const item = {
            workspaceId,
            triggerId,
            workflowId,
            appId,
            eventType,
            triggerType: triggerType || 'webhook',
            config: config || {},
            lastPollTime: triggerType === 'poll' ? now : null,
            status: 'active',
            createdAt: now,
            updatedAt: now
        };

        await dynamoService.put(TABLE_TRIGGERS, item);
        console.log(`[Triggers] Created trigger ${triggerId} for ${appId}:${eventType}`);
        return item;
    },

    /**
     * Find all triggers for a specific event (used by webhooks)
     * @param {string} appId
     * @param {string} eventType - Optional, filters by event type
     */
    findTriggersForEvent: async (appId, eventType = null) => {
        try {
            // Scan for matching triggers (in production, use GSI for efficiency)
            const result = await dynamoService.scan({
                TableName: TABLE_TRIGGERS,
                FilterExpression: eventType
                    ? 'appId = :appId AND eventType = :eventType AND #status = :active'
                    : 'appId = :appId AND #status = :active',
                ExpressionAttributeNames: {
                    '#status': 'status'
                },
                ExpressionAttributeValues: eventType
                    ? { ':appId': appId, ':eventType': eventType, ':active': 'active' }
                    : { ':appId': appId, ':active': 'active' }
            });

            return result.Items || [];
        } catch (error) {
            console.error('[Triggers] Error finding triggers:', error.message);
            return [];
        }
    },

    /**
     * Find all polling triggers (used by polling service)
     */
    findPollingTriggers: async () => {
        try {
            const result = await dynamoService.scan({
                TableName: TABLE_TRIGGERS,
                FilterExpression: 'triggerType = :poll AND #status = :active',
                ExpressionAttributeNames: {
                    '#status': 'status'
                },
                ExpressionAttributeValues: {
                    ':poll': 'poll',
                    ':active': 'active'
                }
            });

            return result.Items || [];
        } catch (error) {
            console.error('[Triggers] Error finding polling triggers:', error.message);
            return [];
        }
    },

    /**
     * Update last poll time for a trigger
     * @param {string} workspaceId
     * @param {string} triggerId
     */
    updateLastPollTime: async (workspaceId, triggerId) => {
        const now = new Date().toISOString();
        await dynamoService.update({
            TableName: TABLE_TRIGGERS,
            Key: { workspaceId, triggerId },
            UpdateExpression: 'SET lastPollTime = :time, updatedAt = :time',
            ExpressionAttributeValues: {
                ':time': now
            }
        });
    },

    /**
     * Get trigger by ID
     * @param {string} workspaceId
     * @param {string} triggerId
     */
    getTrigger: async (workspaceId, triggerId) => {
        try {
            const result = await dynamoService.get(TABLE_TRIGGERS, { workspaceId, triggerId });
            return result.Item || null;
        } catch (error) {
            console.error('[Triggers] Error getting trigger:', error.message);
            return null;
        }
    },

    /**
     * List all triggers for a workspace
     * @param {string} workspaceId
     */
    listTriggers: async (workspaceId) => {
        try {
            const result = await dynamoService.query({
                TableName: TABLE_TRIGGERS,
                KeyConditionExpression: 'workspaceId = :ws',
                ExpressionAttributeValues: {
                    ':ws': workspaceId
                }
            });
            return result.Items || [];
        } catch (error) {
            console.error('[Triggers] Error listing triggers:', error.message);
            return [];
        }
    },

    /**
     * Delete a trigger
     * @param {string} workspaceId
     * @param {string} triggerId
     */
    deleteTrigger: async (workspaceId, triggerId) => {
        await dynamoService.delete(TABLE_TRIGGERS, { workspaceId, triggerId });
        console.log(`[Triggers] Deleted trigger ${triggerId}`);
        return { success: true };
    },

    /**
     * Pause/Resume a trigger
     * @param {string} workspaceId
     * @param {string} triggerId
     * @param {string} status - "active" | "paused"
     */
    setTriggerStatus: async (workspaceId, triggerId, status) => {
        await dynamoService.update({
            TableName: TABLE_TRIGGERS,
            Key: { workspaceId, triggerId },
            UpdateExpression: 'SET #status = :status, updatedAt = :time',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
                ':status': status,
                ':time': new Date().toISOString()
            }
        });
        return { success: true };
    }
};

module.exports = triggersService;
