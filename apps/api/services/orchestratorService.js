/**
 * Orchestrator Service
 * 
 * The heart of the automation engine. Executes workflows by:
 * 1. Validating workflow structure (DAG)
 * 2. Traversing nodes in topological order
 * 3. Supporting parallel execution of independent branches
 * 4. Tracking execution state for pause/resume
 * 5. Handling errors and retries
 * 6. Enforcing execution timeouts
 */

const { v4: uuidv4 } = require('uuid');
const dynamoService = require('./dynamoService');
const websocketService = require('./websocketService');
const connectorVaultService = require('./connectorVaultService');
const { executeNode, hasNode } = require('../nodes');
const {
    validateWorkflow,
    getExecutionLevels,
    getStartNodes,
    topologicalSort
} = require('../utils/dagUtils');
const { withRetry, getNodeRetryConfig } = require('../utils/retryPolicy');

const TABLE_RUNS = 'genofx-workflow-runs';
const TABLE_EXECUTION_STATE = 'genofx-workflow-state';

// Execution timeout configuration
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;  // 5 minutes default
const MAX_TIMEOUT_MS = 30 * 60 * 1000;     // 30 minutes max
const NODE_TIMEOUT_MS = 2 * 60 * 1000;     // 2 minutes per node

/**
 * Create a promise that rejects after specified timeout
 */
function createTimeoutPromise(ms, message = 'Execution timeout exceeded') {
    return new Promise((_, reject) => {
        setTimeout(() => {
            reject(new Error(message));
        }, ms);
    });
}

/**
 * Execute with timeout wrapper
 */
async function executeWithTimeout(fn, timeoutMs, timeoutMessage) {
    return Promise.race([
        fn(),
        createTimeoutPromise(timeoutMs, timeoutMessage)
    ]);
}

/**
 * Execute a workflow
 */
async function execute(workflow, input = {}, options = {}) {
    const runId = options.runId || uuidv4();
    const workspaceId = options.workspaceId || workflow.workspaceId;
    const testMode = options.testMode || false;

    // Calculate workflow timeout
    const nodeCount = (workflow.nodes || []).length;
    const calculatedTimeout = Math.min(
        Math.max(nodeCount * NODE_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
        MAX_TIMEOUT_MS
    );
    const timeoutMs = options.timeoutMs || calculatedTimeout;

    console.log(`[Orchestrator] Starting workflow "${workflow.name}" (Run: ${runId}, Timeout: ${timeoutMs / 1000}s)`);

    // Initialize execution state
    const executionState = {
        runId,
        workflowId: workflow.id,
        workspaceId,
        status: 'running',
        startedAt: new Date().toISOString(),
        completedAt: null,
        nodes: workflow.nodes || [],
        edges: workflow.edges || [],
        nodeStates: {}, // nodeId -> { status, input, output, error, startedAt, completedAt }
        globalInput: input,
        globalOutput: null,
        logs: [],
        testMode,
        io: options.io || null,  // WebSocket IO instance
        timeoutMs  // Store for reference
    };

    try {
        // Validate workflow
        const validation = validateWorkflow(executionState.nodes, executionState.edges);
        if (!validation.isValid) {
            throw new Error(`Invalid workflow: ${validation.errors.join(', ')}`);
        }

        // Save initial state
        await saveExecutionState(executionState);

        // Broadcast run started
        if (executionState.io) {
            websocketService.broadcastRunStarted(
                executionState.io,
                workflow.id,
                runId,
                { workflowName: workflow.name, startedAt: executionState.startedAt }
            );
        }

        // Get execution levels for parallel processing
        const levels = getExecutionLevels(executionState.nodes, executionState.edges);
        console.log(`[Orchestrator] Execution levels: ${levels.size}`);

        // Execute level by level
        for (const [level, nodeIds] of levels) {
            console.log(`[Orchestrator] Executing level ${level}: ${nodeIds.join(', ')}`);

            // Execute all nodes at this level in parallel
            const results = await Promise.allSettled(
                nodeIds.map(nodeId => executeNodeWrapper(executionState, nodeId))
            );

            // Process results
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const nodeId = nodeIds[i];

                if (result.status === 'rejected') {
                    executionState.nodeStates[nodeId] = {
                        ...executionState.nodeStates[nodeId],
                        status: 'failed',
                        error: result.reason?.message || 'Unknown error',
                        completedAt: new Date().toISOString()
                    };

                    // Check if we should fail the entire workflow
                    const node = executionState.nodes.find(n => n.id === nodeId);
                    if (!node?.data?.continueOnError) {
                        throw result.reason;
                    }
                }
            }

            // Save state after each level
            await saveExecutionState(executionState);
        }

        // Success
        executionState.status = 'completed';
        executionState.completedAt = new Date().toISOString();
        executionState.globalOutput = collectOutputs(executionState);

    } catch (error) {
        console.error(`[Orchestrator] Workflow failed: ${error.message}`);
        executionState.status = 'failed';
        executionState.completedAt = new Date().toISOString();
        executionState.logs.push({
            level: 'error',
            message: error.message,
            timestamp: new Date().toISOString()
        });
    }

    // Save final run record
    await saveRunRecord(executionState);
    await saveExecutionState(executionState);

    // Broadcast final status
    if (executionState.io) {
        if (executionState.status === 'completed') {
            websocketService.broadcastRunCompleted(
                executionState.io,
                workflow.id,
                runId,
                { durationMs: new Date(executionState.completedAt) - new Date(executionState.startedAt) }
            );
        } else {
            websocketService.broadcastRunFailed(
                executionState.io,
                workflow.id,
                runId,
                { error: executionState.logs[executionState.logs.length - 1]?.message || 'Unknown error' }
            );
        }
    }

    console.log(`[Orchestrator] Workflow "${workflow.name}" completed with status: ${executionState.status}`);

    return {
        runId,
        status: executionState.status,
        output: executionState.globalOutput,
        durationMs: new Date(executionState.completedAt) - new Date(executionState.startedAt),
        nodeStates: executionState.nodeStates,
        logs: executionState.logs
    };
}

/**
 * Execute a single node with context
 */
async function executeNodeWrapper(state, nodeId) {
    const node = state.nodes.find(n => n.id === nodeId);
    if (!node) {
        throw new Error(`Node not found: ${nodeId}`);
    }

    const nodeType = node.type || node.data?.type || 'unknown';

    // --- Start: Conditional Branching Logic ---
    // Check if we should skip this node based on incoming edges
    const incomingEdges = state.edges.filter(e => e.target === nodeId);
    if (incomingEdges.length > 0) {
        const activeEdges = incomingEdges.filter(edge => {
            const sourceState = state.nodeStates[edge.source];
            // If source was skipped, this path is dead
            if (sourceState && sourceState.status === 'skipped') return false;
            // If source didn't complete successfully, this path is dead
            if (!sourceState || sourceState.status !== 'completed') return false;

            // Check specific output handles for Condition Nodes
            const sourceOutput = sourceState.output || {};
            if (Array.isArray(sourceOutput.activeOutputs)) {
                // If edge has a handle, it must be in the active list
                if (edge.sourceHandle) {
                    return sourceOutput.activeOutputs.includes(edge.sourceHandle);
                }
                // If no handle, allow if 'default' or implicit match (fallback)
                return sourceOutput.activeOutputs.includes('default') || sourceOutput.activeOutputs.length > 0;
            }
            return true; // Standard node always activates edge
        });

        if (activeEdges.length === 0) {
            console.log(`  → Skipping node [${nodeId}] (No active incoming paths)`);
            state.nodeStates[nodeId] = {
                status: 'skipped',
                startedAt: new Date().toISOString(),
                completedAt: new Date().toISOString(),
                input: null,
                output: null,
                error: null
            };
            return { status: 'skipped' };
        }
    }
    // --- End: Conditional Branching Logic ---

    console.log(`  → Executing node [${nodeId}] type=${nodeType}`);

    // Initialize node state
    state.nodeStates[nodeId] = {
        status: 'running',
        startedAt: new Date().toISOString(),
        input: null,
        output: null,
        error: null,
        completedAt: null
    };

    // Broadcast node started
    if (state.io) {
        websocketService.broadcastNodeStarted(state.io, state.workflowId, state.runId, nodeId, {
            nodeType,
            startedAt: state.nodeStates[nodeId].startedAt
        });
    }

    // Gather input from connected nodes
    const nodeInput = gatherNodeInput(state, nodeId);
    state.nodeStates[nodeId].input = nodeInput;

    // Build execution context
    const context = {
        workflowId: state.workflowId,
        runId: state.runId,
        workspaceId: state.workspaceId,
        nodeId,
        input: nodeInput,
        globalInput: state.globalInput,
        testMode: state.testMode,
        logs: [],
        getCredentials: async (connectionId) => {
            try {
                const secret = await connectorVaultService.getSecretForExecution(state.workspaceId, connectionId);
                return secret ? secret.credentials : {};
            } catch (err) {
                console.error(`[Orchestrator] Failed to get credentials for ${connectionId}:`, err.message);
                return {};
            }
        }
    };

    // Execute node with timeout and retry
    const config = node.data || {};
    const retryConfig = getNodeRetryConfig(nodeType, config.retry);
    const perNodeTimeout = config.timeoutMs || NODE_TIMEOUT_MS;

    const result = await executeWithTimeout(
        () => withRetry(
            () => executeNode(nodeType, config, context),
            retryConfig
        ),
        perNodeTimeout,
        `Node ${nodeId} (${nodeType}) execution timed out after ${perNodeTimeout / 1000}s`
    );

    // Update node state
    state.nodeStates[nodeId].status = 'completed';
    state.nodeStates[nodeId].output = result;
    state.nodeStates[nodeId].completedAt = new Date().toISOString();
    state.nodeStates[nodeId].logs = context.logs;

    // Broadcast node completed
    if (state.io) {
        websocketService.broadcastNodeCompleted(state.io, state.workflowId, state.runId, nodeId, {
            durationMs: new Date(state.nodeStates[nodeId].completedAt) - new Date(state.nodeStates[nodeId].startedAt)
        });
    }

    return result;
}

/**
 * Gather input for a node from its dependencies
 */
function gatherNodeInput(state, nodeId) {
    const incomingEdges = state.edges.filter(e => e.target === nodeId);
    const node = state.nodes.find(n => n.id === nodeId);

    if (incomingEdges.length === 0) {
        // Start node - use global input
        return state.globalInput;
    }

    // Check if this is an AI Agent node with special handles
    const isAIAgent = node?.type === 'aiAgent';
    
    // Separate edges by handle type
    const mainEdges = incomingEdges.filter(e => !e.targetHandle || e.targetHandle === 'input');
    const modelEdges = incomingEdges.filter(e => e.targetHandle === 'model');
    const memoryEdges = incomingEdges.filter(e => e.targetHandle === 'memory');
    const toolsEdges = incomingEdges.filter(e => e.targetHandle === 'tools');

    // Gather main workflow input
    let mainInput = {};
    if (mainEdges.length === 1) {
        mainInput = state.nodeStates[mainEdges[0].source]?.output || {};
    } else if (mainEdges.length > 1) {
        mainEdges.forEach(edge => {
            const sourceOutput = state.nodeStates[edge.source]?.output || {};
            Object.assign(mainInput, sourceOutput);
        });
    } else if (!isAIAgent) {
        // Non-AI Agent nodes with only special handles still need global input
        mainInput = state.globalInput;
    }

    // For AI Agent, gather sub-node configs
    if (isAIAgent) {
        // Model config (single)
        if (modelEdges.length > 0) {
            const modelNode = state.nodes.find(n => n.id === modelEdges[0].source);
            const modelOutput = state.nodeStates[modelEdges[0].source]?.output || {};
            mainInput.aiModel = {
                ...modelNode?.data?.config,
                ...modelOutput
            };
        }

        // Memory configs (can be multiple)
        memoryEdges.forEach((edge, index) => {
            const memoryNode = state.nodes.find(n => n.id === edge.source);
            const memoryOutput = state.nodeStates[edge.source]?.output || {};
            mainInput[`aiMemory_${index}`] = {
                ...memoryNode?.data?.config,
                ...memoryOutput
            };
        });

        // Tool configs (can be multiple)
        toolsEdges.forEach((edge, index) => {
            const toolNode = state.nodes.find(n => n.id === edge.source);
            const toolOutput = state.nodeStates[edge.source]?.output || {};
            mainInput[`aiTool_${index}`] = {
                ...toolNode?.data?.config,
                ...toolOutput
            };
        });

        // If no main input edges, use global input for the prompt
        if (mainEdges.length === 0) {
            mainInput = { ...state.globalInput, ...mainInput };
        }
    }

    return mainInput;
}

/**
 * Collect final outputs from end nodes
 */
function collectOutputs(state) {
    // Find nodes with no outgoing edges (end nodes)
    const hasOutgoing = new Set();
    state.edges.forEach(e => hasOutgoing.add(e.source));

    const endNodes = state.nodes.filter(n => !hasOutgoing.has(n.id));

    if (endNodes.length === 1) {
        return state.nodeStates[endNodes[0].id]?.output;
    }

    // Multiple end nodes - return object with all outputs
    const outputs = {};
    endNodes.forEach(node => {
        outputs[node.id] = state.nodeStates[node.id]?.output;
    });

    return outputs;
}

/**
 * Save execution state for pause/resume
 */
async function saveExecutionState(state) {
    try {
        await dynamoService.put(TABLE_EXECUTION_STATE, {
            workflowId: state.workflowId,
            runId: state.runId,
            workspaceId: state.workspaceId,
            status: state.status,
            nodeStates: state.nodeStates,
            updatedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error('[Orchestrator] Failed to save execution state:', error.message);
    }
}

/**
 * Save final run record
 */
async function saveRunRecord(state) {
    const runItem = {
        workflowId: state.workflowId,
        id: state.runId,
        workspaceId: state.workspaceId,
        status: state.status,
        startedAt: state.startedAt,
        executedAt: state.startedAt, // Alias for compatibility
        completedAt: state.completedAt,
        durationMs: new Date(state.completedAt) - new Date(state.startedAt),
        nodeCount: state.nodes.length,
        logs: state.logs,
        nodeStates: state.nodeStates,
        testMode: state.testMode
    };

    try {
        await dynamoService.put(TABLE_RUNS, runItem);
    } catch (error) {
        console.error('[Orchestrator] Failed to save run record:', error.message);
    }
}

/**
 * Resume a paused workflow from last checkpoint
 */
async function resumeExecution(workflowId, runId) {
    // Load saved state
    const stateResult = await dynamoService.get(TABLE_EXECUTION_STATE, {
        workflowId,
        runId
    });

    if (!stateResult.Item) {
        throw new Error('Execution state not found');
    }

    const savedState = stateResult.Item;

    if (savedState.status !== 'paused') {
        throw new Error(`Cannot resume workflow in status: ${savedState.status}`);
    }

    // TODO: Continue from last completed node
    console.log('[Orchestrator] Resume not fully implemented yet');

    return savedState;
}

/**
 * Pause a running workflow
 */
async function pauseExecution(workflowId, runId) {
    const stateResult = await dynamoService.get(TABLE_EXECUTION_STATE, {
        workflowId,
        runId
    });

    if (!stateResult.Item) {
        throw new Error('Execution state not found');
    }

    const state = stateResult.Item;
    state.status = 'paused';

    await saveExecutionState(state);

    return state;
}

module.exports = {
    execute,
    resumeExecution,
    pauseExecution
};
