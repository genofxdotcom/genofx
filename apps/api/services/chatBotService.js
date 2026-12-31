const workflowService = require('./workflowService');
const orchestratorService = require('./orchestratorService');

/**
 * Executes a workflow on behalf of a chat bot interaction.
 * Delegates to workflowService for data access (no direct DynamoDB calls).
 * @param {string} workflowId 
 * @param {string} workspaceId 
 * @param {Object} input - Contains message, chatContext, etc.
 * @returns {Promise<Object>} Execution result
 */
exports.executeBotWorkflow = async (workflowId, workspaceId, input) => {
    try {
        console.log(`[ChatBot] Executing workflow ${workflowId} for bot interaction`);

        // 1. Verify workflow exists and is active
        const workflow = await workflowService.getWorkflow(workspaceId, workflowId);

        if (!workflow || !workflow.isActive) {
            throw new Error('Workflow not found or inactive');
        }

        // 2. Validate it has a chat trigger
        const nodes = workflow.nodes || [];
        const hasChatTrigger = nodes.some(n =>
            n.type === 'chat' ||
            n.type === 'chatInterface' ||
            (n.type === 'trigger' && (n.data.label || '').toLowerCase().includes('chat'))
        );

        if (!hasChatTrigger) {
            throw new Error('Workflow does not have a chat trigger');
        }

        // 3. Execute Workflow via Orchestrator
        const execResult = await orchestratorService.execute(workflow, input, { workspaceId });

        return execResult;

    } catch (error) {
        console.error('[ChatBot] Execution failed:', error);
        throw error;
    }
};

/**
 * Gets all active workflows that act as Chat Bots
 * @param {string} workspaceId 
 * @returns {Promise<Array>} List of bot-compatible workflows
 */
exports.getActiveChatBots = async (workspaceId) => {
    try {
        const workflows = await workflowService.listWorkflows(workspaceId);

        // Filter for active workflows with chat triggers
        return (workflows || []).filter(w => {
            if (!w.isActive) return false;
            const nodes = w.nodes || [];
            return nodes.some(n =>
                n.type === 'chat' ||
                n.type === 'chatInterface' ||
                (n.type === 'trigger' && (n.data?.label || '').toLowerCase().includes('chat'))
            );
        });
    } catch (error) {
        console.error('[ChatBot] Failed to list bots:', error);
        return [];
    }
};
