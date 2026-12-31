/**
 * Dead Letter Queue (DLQ) Service
 * 
 * Handles failed workflow executions:
 * - Stores failed runs for later inspection
 * - Allows manual retry
 * - Provides failure analytics
 */

const { v4: uuidv4 } = require('uuid');
const dynamoService = require('./dynamoService');

const TABLE_DLQ = 'genofx-workflow-dlq';

const dlqService = {
    /**
     * Add a failed execution to the DLQ
     */
    addFailure: async (workspaceId, failure) => {
        const failureId = uuidv4();
        const now = new Date().toISOString();

        const dlqItem = {
            workspaceId,
            id: failureId,
            workflowId: failure.workflowId,
            runId: failure.runId,
            nodeId: failure.nodeId,
            error: {
                message: failure.error?.message || 'Unknown error',
                stack: failure.error?.stack,
                code: failure.error?.code
            },
            input: failure.input,
            nodeConfig: failure.nodeConfig,
            executionState: failure.executionState,
            retryCount: 0,
            maxRetries: failure.maxRetries || 3,
            status: 'pending', // pending, retrying, resolved, abandoned
            createdAt: now,
            updatedAt: now,
            lastRetryAt: null,
            resolvedAt: null
        };

        await dynamoService.put(TABLE_DLQ, dlqItem);
        console.log(`[DLQ] Added failure ${failureId} for workflow ${failure.workflowId}`);

        return dlqItem;
    },

    /**
     * Get all DLQ items for a workspace
     */
    listFailures: async (workspaceId, options = {}) => {
        const { status, limit = 50 } = options;

        try {
            let params = {
                TableName: TABLE_DLQ,
                KeyConditionExpression: 'workspaceId = :ws',
                ExpressionAttributeValues: {
                    ':ws': workspaceId
                },
                Limit: limit,
                ScanIndexForward: false // Newest first
            };

            if (status) {
                params.FilterExpression = '#status = :status';
                params.ExpressionAttributeNames = { '#status': 'status' };
                params.ExpressionAttributeValues[':status'] = status;
            }

            const result = await dynamoService.query(params);
            return result.Items || [];
        } catch (error) {
            console.error('[DLQ] List failures error:', error);
            return [];
        }
    },

    /**
     * Get a single DLQ item
     */
    getFailure: async (workspaceId, failureId) => {
        const result = await dynamoService.get(TABLE_DLQ, {
            workspaceId,
            id: failureId
        });
        return result.Item;
    },

    /**
     * Retry a failed execution
     */
    retryFailure: async (workspaceId, failureId) => {
        const failure = await dlqService.getFailure(workspaceId, failureId);
        if (!failure) throw new Error('DLQ item not found');

        if (failure.retryCount >= failure.maxRetries) {
            throw new Error('Maximum retry count exceeded');
        }

        // Update status
        const updated = {
            ...failure,
            status: 'retrying',
            retryCount: failure.retryCount + 1,
            lastRetryAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        await dynamoService.put(TABLE_DLQ, updated);

        // Attempt to re-execute the failed node/workflow
        try {
            const workflowService = require('./workflowService');
            const result = await workflowService.executeWorkflow(
                workspaceId,
                failure.workflowId,
                failure.input || {},
                { retryFromDLQ: true }
            );

            // Mark as resolved if successful
            if (result.status === 'completed') {
                await dlqService.resolveFailure(workspaceId, failureId, result.id);
            } else {
                // Re-add to DLQ if failed again
                updated.status = 'pending';
                await dynamoService.put(TABLE_DLQ, updated);
            }

            return result;
        } catch (error) {
            // Update failure with new error
            updated.status = 'pending';
            updated.error = {
                ...updated.error,
                lastRetryError: error.message
            };
            await dynamoService.put(TABLE_DLQ, updated);
            throw error;
        }
    },

    /**
     * Mark a failure as resolved
     */
    resolveFailure: async (workspaceId, failureId, resolvedRunId = null) => {
        const failure = await dlqService.getFailure(workspaceId, failureId);
        if (!failure) throw new Error('DLQ item not found');

        const updated = {
            ...failure,
            status: 'resolved',
            resolvedAt: new Date().toISOString(),
            resolvedRunId,
            updatedAt: new Date().toISOString()
        };

        await dynamoService.put(TABLE_DLQ, updated);
        return updated;
    },

    /**
     * Abandon a failure (give up retrying)
     */
    abandonFailure: async (workspaceId, failureId, reason = '') => {
        const failure = await dlqService.getFailure(workspaceId, failureId);
        if (!failure) throw new Error('DLQ item not found');

        const updated = {
            ...failure,
            status: 'abandoned',
            abandonedAt: new Date().toISOString(),
            abandonReason: reason,
            updatedAt: new Date().toISOString()
        };

        await dynamoService.put(TABLE_DLQ, updated);
        return updated;
    },

    /**
     * Get DLQ statistics for a workspace
     */
    getStats: async (workspaceId) => {
        try {
            const result = await dynamoService.query({
                TableName: TABLE_DLQ,
                KeyConditionExpression: 'workspaceId = :ws',
                ExpressionAttributeValues: { ':ws': workspaceId }
            });

            const items = result.Items || [];

            return {
                total: items.length,
                pending: items.filter(i => i.status === 'pending').length,
                retrying: items.filter(i => i.status === 'retrying').length,
                resolved: items.filter(i => i.status === 'resolved').length,
                abandoned: items.filter(i => i.status === 'abandoned').length,
                byWorkflow: items.reduce((acc, i) => {
                    acc[i.workflowId] = (acc[i.workflowId] || 0) + 1;
                    return acc;
                }, {})
            };
        } catch (error) {
            console.error('[DLQ] Get stats error:', error);
            return { total: 0, pending: 0, retrying: 0, resolved: 0, abandoned: 0 };
        }
    },

    /**
     * Purge old resolved/abandoned items
     */
    purgeOld: async (workspaceId, daysOld = 30) => {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - daysOld);
        const cutoffIso = cutoff.toISOString();

        try {
            const result = await dynamoService.query({
                TableName: TABLE_DLQ,
                KeyConditionExpression: 'workspaceId = :ws',
                FilterExpression: '(#status = :resolved OR #status = :abandoned) AND updatedAt < :cutoff',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                    ':ws': workspaceId,
                    ':resolved': 'resolved',
                    ':abandoned': 'abandoned',
                    ':cutoff': cutoffIso
                }
            });

            const toDelete = result.Items || [];
            let deleted = 0;

            for (const item of toDelete) {
                await dynamoService.delete(TABLE_DLQ, {
                    workspaceId,
                    id: item.id
                });
                deleted++;
            }

            console.log(`[DLQ] Purged ${deleted} old items`);
            return { deleted };
        } catch (error) {
            console.error('[DLQ] Purge error:', error);
            return { deleted: 0, error: error.message };
        }
    }
};

module.exports = dlqService;
