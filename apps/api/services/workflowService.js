/**
 * Workflow Service — RDS-backed (replaces DynamoDB)
 */
const { query } = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const { log } = require('../utils/logger');

let lambdaClient = null;
function getLambdaClient() {
    if (!lambdaClient) {
        const { LambdaClient } = require('@aws-sdk/client-lambda');
        lambdaClient = new LambdaClient({ region: process.env.AWS_REGION || 'ap-south-1' });
    }
    return lambdaClient;
}

const INSTANCE_EXECUTION_NODES = ['puppeteer', 'browser', 'ffmpeg', 'local-fs', 'playwright'];

const workflowService = {
    createWorkflow: async (workspaceId, { name, description, nodes, edges, trigger }) => {
        const result = await query(
            `INSERT INTO workflows (workspace_id, name, description, nodes, edges, trigger, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, false)
             RETURNING *`,
            [workspaceId, name, description || '', JSON.stringify(nodes || []),
             JSON.stringify(edges || []), JSON.stringify(trigger || { type: 'manual' })]
        );
        const wf = result.rows[0];

        // Register cron trigger
        if (trigger?.type === 'cron' && trigger.cron) {
            try {
                const triggerService = require('./triggerService');
                await triggerService.createTrigger(workspaceId, wf.id, {
                    type: 'cron', cronExpression: trigger.cron,
                    cronTimezone: trigger.timezone || 'UTC', isActive: true
                });
            } catch (e) { log.warn('Failed to register cron trigger', { error: e.message }); }
        }

        return workflowService._normalize(wf);
    },

    listWorkflows: async (workspaceId) => {
        try {
            const result = await query(
                'SELECT * FROM workflows WHERE workspace_id = $1 ORDER BY updated_at DESC',
                [workspaceId]
            );
            return result.rows.map(workflowService._normalize);
        } catch (error) {
            log.error('Error listing workflows', { workspaceId, error: error.message });
            return [];
        }
    },

    getWorkflow: async (workspaceId, workflowId) => {
        const result = await query(
            'SELECT * FROM workflows WHERE workspace_id = $1 AND id = $2',
            [workspaceId, workflowId]
        );
        return result.rows[0] ? workflowService._normalize(result.rows[0]) : null;
    },

    updateWorkflow: async (workspaceId, workflowId, updates) => {
        const sets = ['updated_at = NOW()'];
        const vals = [workspaceId, workflowId];
        let i = 3;
        const allowed = { name: 'name', description: 'description', is_active: 'is_active', isActive: 'is_active' };
        for (const [k, col] of Object.entries(allowed)) {
            if (updates[k] !== undefined) { sets.push(`${col} = $${i++}`); vals.push(updates[k]); }
        }
        if (updates.nodes !== undefined) { sets.push(`nodes = $${i++}`); vals.push(JSON.stringify(updates.nodes)); }
        if (updates.edges !== undefined) { sets.push(`edges = $${i++}`); vals.push(JSON.stringify(updates.edges)); }
        if (updates.trigger !== undefined) { sets.push(`trigger = $${i++}`); vals.push(JSON.stringify(updates.trigger)); }

        const result = await query(
            `UPDATE workflows SET ${sets.join(', ')} WHERE workspace_id = $1 AND id = $2 RETURNING *`,
            vals
        );
        return result.rows[0] ? workflowService._normalize(result.rows[0]) : null;
    },

    deleteWorkflow: async (workspaceId, workflowId) => {
        await query('DELETE FROM workflows WHERE workspace_id = $1 AND id = $2', [workspaceId, workflowId]);
        return true;
    },

    executeWorkflow: async (workspaceId, workflowId, input, options = {}) => {
        const workflow = await workflowService.getWorkflow(workspaceId, workflowId);
        if (!workflow) throw new Error('Workflow not found');

        const runId = uuidv4();
        const startedAt = new Date().toISOString();

        // Create run record
        await query(
            `INSERT INTO workflow_runs (id, workflow_id, workspace_id, status, input, started_at)
             VALUES ($1, $2, $3, 'running', $4, $5)`,
            [runId, workflowId, workspaceId, JSON.stringify(input || {}), startedAt]
        );

        // Update workflow run count
        await query(
            'UPDATE workflows SET run_count = run_count + 1, last_run_at = NOW() WHERE id = $1',
            [workflowId]
        );

        try {
            const { executeNode } = require('../nodes');
            const nodes = workflow.nodes || [];
            const edges = workflow.edges || [];
            let currentOutput = input || {};
            const logs = [];

            // Simple sequential execution (topological sort for complex graphs)
            const sortedNodes = workflowService._topoSort(nodes, edges);

            for (const node of sortedNodes) {
                try {
                    const nodeType = node.type || node.data?.type || 'function';
                    const nodeConfig = node.data?.config || node.config || {};
                    const context = {
                        workflowId, runId, workspaceId,
                        nodeId: node.id,
                        input: currentOutput,
                        globalInput: input,
                        testMode: false,
                        logs,
                    };

                    // Emit real-time update
                    if (options.io) {
                        options.io.to(`workspace:${workspaceId}`).emit('workflow:node:start', {
                            runId, nodeId: node.id, workflowId
                        });
                    }

                    // Route dynamic nodes through executeDynamicNode
                    let result;
                    const isDynamic = nodeType === 'dynamic' || node.data?.nodeSchemaId || node.data?.isDynamic;
                    if (isDynamic) {
                        const { executeDynamicNode } = require('../handlers/nodeExecutor');
                        result = await executeDynamicNode({
                            nodeId: node.data?.nodeSchemaId || node.id,
                            nodeSchema: node.data?.nodeSchema || null,
                            inputData: currentOutput,
                            workspaceId,
                            connectionId: node.data?.connectionId || nodeConfig.connectionId,
                        });
                        if (!result.success) throw new Error(result.error || 'Dynamic node failed');
                        result = result.data;
                    } else {
                        result = await executeNode(nodeType, nodeConfig, context);
                    }
                    currentOutput = result?.output || result || currentOutput;
                    logs.push({ nodeId: node.id, status: 'success', output: currentOutput });

                    if (options.io) {
                        options.io.to(`workspace:${workspaceId}`).emit('workflow:node:complete', {
                            runId, nodeId: node.id, workflowId, output: currentOutput
                        });
                    }
                } catch (nodeError) {
                    logs.push({ nodeId: node.id, status: 'error', error: nodeError.message });
                    throw nodeError;
                }
            }

            // Mark run as success
            const completedAt = new Date().toISOString();
            const durationMs = new Date(completedAt) - new Date(startedAt);
            await query(
                `UPDATE workflow_runs SET status = 'success', output = $1, logs = $2,
                 completed_at = $3, duration_ms = $4 WHERE id = $5`,
                [JSON.stringify(currentOutput), JSON.stringify(logs), completedAt, durationMs, runId]
            );

            return { runId, status: 'success', output: currentOutput, logs, durationMs };
        } catch (error) {
            await query(
                `UPDATE workflow_runs SET status = 'failed', logs = $1, completed_at = NOW() WHERE id = $2`,
                [JSON.stringify([{ error: error.message }]), runId]
            );
            throw error;
        }
    },

    getRunHistory: async (workspaceId, workflowId, limit = 20) => {
        const result = await query(
            `SELECT * FROM workflow_runs WHERE workspace_id = $1 AND workflow_id = $2
             ORDER BY started_at DESC LIMIT $3`,
            [workspaceId, workflowId, limit]
        );
        return result.rows;
    },

    getGlobalRunHistory: async (workspaceId, limit = 50) => {
        const result = await query(
            `SELECT wr.*, w.name as workflow_name FROM workflow_runs wr
             LEFT JOIN workflows w ON wr.workflow_id = w.id
             WHERE wr.workspace_id = $1 ORDER BY wr.started_at DESC LIMIT $2`,
            [workspaceId, limit]
        );
        return result.rows;
    },

    // Normalize DB row to API format
    _normalize: (row) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        name: row.name,
        description: row.description,
        nodes: typeof row.nodes === 'string' ? JSON.parse(row.nodes) : (row.nodes || []),
        edges: typeof row.edges === 'string' ? JSON.parse(row.edges) : (row.edges || []),
        trigger: typeof row.trigger === 'string' ? JSON.parse(row.trigger) : (row.trigger || { type: 'manual' }),
        isActive: row.is_active,
        is_active: row.is_active,
        runCount: row.run_count,
        lastRunAt: row.last_run_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    }),

    // Simple topological sort for node execution order
    _topoSort: (nodes, edges) => {
        if (!edges || edges.length === 0) return nodes;
        const nodeMap = new Map(nodes.map(n => [n.id, n]));
        const inDegree = new Map(nodes.map(n => [n.id, 0]));
        const adj = new Map(nodes.map(n => [n.id, []]));

        for (const edge of edges) {
            const src = edge.source || edge.from;
            const tgt = edge.target || edge.to;
            if (adj.has(src)) adj.get(src).push(tgt);
            if (inDegree.has(tgt)) inDegree.set(tgt, inDegree.get(tgt) + 1);
        }

        const queue = [];
        for (const [id, deg] of inDegree) { if (deg === 0) queue.push(id); }

        const sorted = [];
        while (queue.length > 0) {
            const id = queue.shift();
            if (nodeMap.has(id)) sorted.push(nodeMap.get(id));
            for (const next of (adj.get(id) || [])) {
                inDegree.set(next, inDegree.get(next) - 1);
                if (inDegree.get(next) === 0) queue.push(next);
            }
        }

        // Add any nodes not in the graph (disconnected)
        for (const node of nodes) {
            if (!sorted.find(n => n.id === node.id)) sorted.push(node);
        }

        return sorted;
    },
};

module.exports = workflowService;
