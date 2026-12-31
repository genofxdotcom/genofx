/**
 * Trigger Service
 * 
 * Manages workflow triggers:
 * - Webhook triggers (incoming HTTP)
 * - Schedule triggers (cron jobs)
 * - Event triggers (internal events)
 */

const { v4: uuidv4 } = require('uuid');
const dynamoService = require('./dynamoService');
const cron = require('node-cron');

const TABLE_TRIGGERS = 'genofx-workflow-triggers';

// In-memory cron job storage (for this Node.js instance)
const activeJobs = new Map();

const triggerService = {
    /**
     * Create a new trigger
     */
    createTrigger: async (workspaceId, workflowId, config) => {
        const triggerId = uuidv4();
        const now = new Date().toISOString();

        const trigger = {
            workspaceId,
            id: triggerId,
            workflowId,
            type: config.type || 'manual', // webhook, cron, event, manual
            isActive: config.isActive !== false,
            config: {
                webhookPath: config.webhookPath,
                webhookSecret: config.webhookSecret,
                cronExpression: config.cronExpression,
                cronTimezone: config.cronTimezone || 'UTC',
                eventSource: config.eventSource,
                eventType: config.eventType
            },
            createdAt: now,
            updatedAt: now,
            lastTriggeredAt: null,
            triggerCount: 0
        };

        await dynamoService.put(TABLE_TRIGGERS, trigger);

        // If cron trigger, schedule it
        if (trigger.type === 'cron' && trigger.isActive) {
            await triggerService.scheduleCronJob(trigger);
        }

        return trigger;
    },

    /**
     * Get triggers for a workflow
     */
    getWorkflowTriggers: async (workspaceId, workflowId) => {
        try {
            const result = await dynamoService.query({
                TableName: TABLE_TRIGGERS,
                IndexName: 'workflowId-index', // GSI needed
                KeyConditionExpression: 'workflowId = :wf',
                ExpressionAttributeValues: {
                    ':wf': workflowId
                }
            });
            return result.Items || [];
        } catch (error) {
            // Fallback: scan with filter if GSI doesn't exist
            console.warn('[Trigger Service] GSI query failed, using scan');
            const result = await dynamoService.scan({
                TableName: TABLE_TRIGGERS,
                FilterExpression: 'workflowId = :wf AND workspaceId = :ws',
                ExpressionAttributeValues: {
                    ':wf': workflowId,
                    ':ws': workspaceId
                }
            });
            return result.Items || [];
        }
    },

    /**
     * Get all triggers for a workspace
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
            console.error('[Trigger Service] List triggers error:', error);
            return [];
        }
    },

    /**
     * Get trigger by ID
     */
    getTrigger: async (workspaceId, triggerId) => {
        const result = await dynamoService.get(TABLE_TRIGGERS, {
            workspaceId,
            id: triggerId
        });
        return result.Item;
    },

    /**
     * Update trigger
     */
    updateTrigger: async (workspaceId, triggerId, updates) => {
        const existing = await triggerService.getTrigger(workspaceId, triggerId);
        if (!existing) throw new Error('Trigger not found');

        const updated = {
            ...existing,
            ...updates,
            config: { ...existing.config, ...(updates.config || {}) },
            updatedAt: new Date().toISOString()
        };

        await dynamoService.put(TABLE_TRIGGERS, updated);

        // Handle cron job updates
        if (updated.type === 'cron') {
            await triggerService.unscheduleCronJob(triggerId);
            if (updated.isActive) {
                await triggerService.scheduleCronJob(updated);
            }
        }

        return updated;
    },

    /**
     * Delete trigger
     */
    deleteTrigger: async (workspaceId, triggerId) => {
        await triggerService.unscheduleCronJob(triggerId);
        await dynamoService.delete(TABLE_TRIGGERS, {
            workspaceId,
            id: triggerId
        });
        return { success: true };
    },

    /**
     * Find webhook trigger by path
     */
    findWebhookTrigger: async (webhookPath) => {
        try {
            const result = await dynamoService.scan({
                TableName: TABLE_TRIGGERS,
                FilterExpression: '#type = :type AND config.webhookPath = :path AND isActive = :active',
                ExpressionAttributeNames: {
                    '#type': 'type'
                },
                ExpressionAttributeValues: {
                    ':type': 'webhook',
                    ':path': webhookPath,
                    ':active': true
                }
            });
            return result.Items?.[0] || null;
        } catch (error) {
            console.error('[Trigger Service] Find webhook error:', error);
            return null;
        }
    },

    /**
     * Generate webhook URL for a trigger
     */
    generateWebhookUrl: (triggerId, baseUrl = '') => {
        return `${baseUrl}/api/triggers/webhook/${triggerId}`;
    },

    /**
     * Record trigger execution
     */
    recordTriggerExecution: async (trigger) => {
        try {
            await dynamoService.put(TABLE_TRIGGERS, {
                ...trigger,
                lastTriggeredAt: new Date().toISOString(),
                triggerCount: (trigger.triggerCount || 0) + 1
            });
        } catch (error) {
            console.error('[Trigger Service] Record execution error:', error);
        }
    },

    /**
     * Schedule a cron job
     */
    scheduleCronJob: async (trigger) => {
        const { id: triggerId, config, workflowId, workspaceId } = trigger;
        const { cronExpression, cronTimezone } = config;

        if (!cronExpression) {
            console.warn(`[Trigger Service] No cron expression for trigger ${triggerId}`);
            return;
        }

        if (!cron.validate(cronExpression)) {
            console.error(`[Trigger Service] Invalid cron expression: ${cronExpression}`);
            return;
        }

        console.log(`[Trigger Service] Scheduling cron job for trigger ${triggerId}: ${cronExpression}`);

        const job = cron.schedule(cronExpression, async () => {
            console.log(`[Trigger Service] Cron trigger fired: ${triggerId}`);

            // Import orchestrator here to avoid circular dependency
            const orchestratorService = require('./orchestratorService');
            const workflowService = require('./workflowService');

            try {
                const workflow = await workflowService.getWorkflow(workspaceId, workflowId);
                if (!workflow) {
                    console.error(`[Trigger Service] Workflow not found: ${workflowId}`);
                    return;
                }

                await orchestratorService.execute(workflow, {
                    triggerType: 'cron',
                    triggerId,
                    scheduledAt: new Date().toISOString()
                }, { workspaceId });

                await triggerService.recordTriggerExecution(trigger);
            } catch (error) {
                console.error(`[Trigger Service] Cron execution error:`, error);
            }
        }, {
            timezone: cronTimezone || 'UTC'
        });

        activeJobs.set(triggerId, job);
    },

    /**
     * Unschedule a cron job
     */
    unscheduleCronJob: async (triggerId) => {
        const job = activeJobs.get(triggerId);
        if (job) {
            job.stop();
            activeJobs.delete(triggerId);
            console.log(`[Trigger Service] Unscheduled cron job: ${triggerId}`);
        }
    },

    /**
     * Initialize all active cron triggers on server startup
     */
    initializeCronJobs: async () => {
        console.log('[Trigger Service] Initializing cron jobs...');

        try {
            const result = await dynamoService.scan({
                TableName: TABLE_TRIGGERS,
                FilterExpression: '#type = :type AND isActive = :active',
                ExpressionAttributeNames: {
                    '#type': 'type'
                },
                ExpressionAttributeValues: {
                    ':type': 'cron',
                    ':active': true
                }
            });

            const triggers = result.Items || [];
            console.log(`[Trigger Service] Found ${triggers.length} active cron triggers`);

            for (const trigger of triggers) {
                await triggerService.scheduleCronJob(trigger);
            }
        } catch (error) {
            console.error('[Trigger Service] Init cron jobs error:', error);
        }
    }
};

module.exports = triggerService;
