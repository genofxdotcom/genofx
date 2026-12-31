import { Node, Edge } from 'reactflow';

/**
 * Recursively shifts a node and all its downstream descendants to the right.
 * Used when inserting a node between two existing nodes to create space.
 * 
 * @param nodes Current list of nodes
 * @param edges Current list of edges
 * @param startNodeId The ID of the node to start shifting from (this node and its children will be shifted)
 * @param shiftAmountX The amount of pixels to shift horizontally
 * @returns A new list of nodes with positions updated
 */
export const shiftSubsequentNodes = (
    nodes: Node[],
    edges: Edge[],
    startNodeId: string,
    shiftAmountX: number = 250
): Node[] => {
    if (!startNodeId) return nodes;

    // 1. Identify all downstream nodes using BFS/DFS
    const visited = new Set<string>();
    const queue = [startNodeId];

    while (queue.length > 0) {
        const currentId = queue.shift()!;
        if (visited.has(currentId)) continue;

        visited.add(currentId);

        // Find all outgoing edges from this node
        const outgoingEdges = edges.filter(e => e.source === currentId);

        // Add targets to queue
        outgoingEdges.forEach(e => {
            // Only visit if not visited to prevent infinite loops (though DAG assumed)
            if (!visited.has(e.target)) {
                queue.push(e.target);
            }
        });
    }

    // 2. Map nodes and shift if they are in the visited set
    return nodes.map(node => {
        if (visited.has(node.id)) {
            return {
                ...node,
                position: {
                    ...node.position,
                    x: node.position.x + shiftAmountX
                }
            };
        }
        return node;
    });
};
