/**
 * DAG Utilities for Workflow Execution
 * 
 * Provides topological sort, cycle detection, and execution ordering
 * for workflow nodes based on their edge connections.
 */

/**
 * Build adjacency list and in-degree map from nodes and edges
 */
function buildGraph(nodes, edges) {
    const adjacencyList = new Map();
    const inDegree = new Map();
    const nodeMap = new Map();

    // Initialize all nodes
    nodes.forEach(node => {
        adjacencyList.set(node.id, []);
        inDegree.set(node.id, 0);
        nodeMap.set(node.id, node);
    });

    // Build edges
    edges.forEach(edge => {
        const { source, target } = edge;
        if (adjacencyList.has(source) && adjacencyList.has(target)) {
            adjacencyList.get(source).push(target);
            inDegree.set(target, inDegree.get(target) + 1);
        }
    });

    return { adjacencyList, inDegree, nodeMap };
}

/**
 * Detect cycles in the workflow graph using DFS
 * Returns { hasCycle: boolean, cyclePath: string[] }
 */
function detectCycle(nodes, edges) {
    const { adjacencyList } = buildGraph(nodes, edges);
    const visited = new Set();
    const recursionStack = new Set();
    const cyclePath = [];

    function dfs(nodeId, path) {
        visited.add(nodeId);
        recursionStack.add(nodeId);
        path.push(nodeId);

        const neighbors = adjacencyList.get(nodeId) || [];
        for (const neighbor of neighbors) {
            if (!visited.has(neighbor)) {
                const result = dfs(neighbor, [...path]);
                if (result) return result;
            } else if (recursionStack.has(neighbor)) {
                // Found cycle
                const cycleStart = path.indexOf(neighbor);
                return path.slice(cycleStart).concat(neighbor);
            }
        }

        recursionStack.delete(nodeId);
        return null;
    }

    for (const node of nodes) {
        if (!visited.has(node.id)) {
            const cycle = dfs(node.id, []);
            if (cycle) {
                return { hasCycle: true, cyclePath: cycle };
            }
        }
    }

    return { hasCycle: false, cyclePath: [] };
}

/**
 * Topological sort using Kahn's algorithm
 * Returns ordered list of node IDs or throws if cycle detected
 */
function topologicalSort(nodes, edges) {
    const { adjacencyList, inDegree } = buildGraph(nodes, edges);
    const queue = [];
    const result = [];

    // Start with nodes that have no dependencies
    inDegree.forEach((degree, nodeId) => {
        if (degree === 0) queue.push(nodeId);
    });

    while (queue.length > 0) {
        const current = queue.shift();
        result.push(current);

        const neighbors = adjacencyList.get(current) || [];
        for (const neighbor of neighbors) {
            inDegree.set(neighbor, inDegree.get(neighbor) - 1);
            if (inDegree.get(neighbor) === 0) {
                queue.push(neighbor);
            }
        }
    }

    // If we didn't process all nodes, there's a cycle
    if (result.length !== nodes.length) {
        throw new Error('Workflow contains a cycle - cannot execute');
    }

    return result;
}

/**
 * Get nodes that are ready to execute (all dependencies complete)
 */
function getReadyNodes(nodes, edges, completedNodeIds) {
    const { adjacencyList, inDegree, nodeMap } = buildGraph(nodes, edges);
    const ready = [];
    const completed = new Set(completedNodeIds);

    nodes.forEach(node => {
        if (completed.has(node.id)) return; // Already done

        // Check if all dependencies are complete
        let allDepsComplete = true;
        edges.forEach(edge => {
            if (edge.target === node.id && !completed.has(edge.source)) {
                allDepsComplete = false;
            }
        });

        // Also check if this node has no incoming edges (start node)
        const hasIncoming = edges.some(e => e.target === node.id);
        if (!hasIncoming || allDepsComplete) {
            ready.push(node);
        }
    });

    // Filter out completed nodes
    return ready.filter(n => !completed.has(n.id));
}

/**
 * Get the start nodes (trigger nodes or nodes with no incoming edges)
 */
function getStartNodes(nodes, edges) {
    const hasIncoming = new Set();
    edges.forEach(edge => hasIncoming.add(edge.target));

    return nodes.filter(node => {
        // Trigger nodes are always start nodes
        if (node.type === 'trigger' || node.type === 'webhook' || node.type === 'cron') {
            return true;
        }
        // Nodes with no incoming edges
        return !hasIncoming.has(node.id);
    });
}

/**
 * Get execution levels for parallel execution
 * Returns Map<level, nodeId[]>
 */
function getExecutionLevels(nodes, edges) {
    const sortedIds = topologicalSort(nodes, edges);
    const levels = new Map();
    const nodeLevel = new Map();

    // Calculate level for each node based on max level of dependencies + 1
    sortedIds.forEach(nodeId => {
        let maxDepLevel = -1;
        edges.forEach(edge => {
            if (edge.target === nodeId) {
                const depLevel = nodeLevel.get(edge.source) || 0;
                maxDepLevel = Math.max(maxDepLevel, depLevel);
            }
        });
        const level = maxDepLevel + 1;
        nodeLevel.set(nodeId, level);

        if (!levels.has(level)) levels.set(level, []);
        levels.get(level).push(nodeId);
    });

    return levels;
}

/**
 * Validate workflow structure
 */
function validateWorkflow(nodes, edges) {
    const errors = [];

    // Check for cycles
    const cycleResult = detectCycle(nodes, edges);
    if (cycleResult.hasCycle) {
        errors.push(`Cycle detected: ${cycleResult.cyclePath.join(' → ')}`);
    }

    // Check for orphan edges (edges pointing to/from non-existent nodes)
    const nodeIds = new Set(nodes.map(n => n.id));
    edges.forEach(edge => {
        if (!nodeIds.has(edge.source)) {
            errors.push(`Edge source "${edge.source}" does not exist`);
        }
        if (!nodeIds.has(edge.target)) {
            errors.push(`Edge target "${edge.target}" does not exist`);
        }
    });

    // Check for start nodes
    const startNodes = getStartNodes(nodes, edges);
    if (startNodes.length === 0 && nodes.length > 0) {
        errors.push('No start node found - workflow has no entry point');
    }

    return {
        isValid: errors.length === 0,
        errors
    };
}

module.exports = {
    buildGraph,
    detectCycle,
    topologicalSort,
    getReadyNodes,
    getStartNodes,
    getExecutionLevels,
    validateWorkflow
};
