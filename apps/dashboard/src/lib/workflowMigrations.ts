/**
 * WORKFLOW JSON MIGRATION SYSTEM
 * ==============================
 * 
 * This file manages backward compatibility for workflow JSON files.
 * When the workflow schema changes, add a new migration function.
 * 
 * STABILITY WARNING
 * -----------------
 * Changes to workflow JSON structure MUST be accompanied by a migration.
 * Never break existing workflows - always migrate them forward.
 * 
 * HOW TO ADD A NEW MIGRATION:
 * 1. Increment CURRENT_VERSION
 * 2. Add a new migration function in the migrations object
 * 3. Migration key = the version you're migrating FROM
 * 4. Test with old workflow files before deploying
 * 
 * SAFE CHANGES (no migration needed):
 * - UI-only changes (styling, labels, colors)
 * - New OPTIONAL fields with sensible defaults
 * - Internal logic that doesn't change data shape
 * - Adding new node types (old files just won't have them)
 * 
 * BREAKING CHANGES (migration required):
 * - Renaming node types (e.g., 'chat' -> 'chatInterface')
 * - Moving/renaming fields in node.data
 * - Changing required fields
 * - Removing or restructuring edge properties
 */

import { Edge, Node } from 'reactflow';

// Current workflow schema version
// Increment this when adding new migrations
export const CURRENT_WORKFLOW_VERSION = 1;

export interface WorkflowJSON {
    version?: number;
    name?: string;
    description?: string;
    nodes: Node[];
    edges: Edge[];
    // Future fields should be optional with defaults
    metadata?: {
        createdAt?: string;
        updatedAt?: string;
        createdBy?: string;
    };
}

type MigrationFn = (workflow: WorkflowJSON) => WorkflowJSON;

/**
 * Migration registry
 * Key = version to migrate FROM
 * Value = function that transforms to the next version
 * 
 * IMPORTANT: Never remove old migrations, only add new ones
 */
const migrations: Record<number, MigrationFn> = {
    // Version 0 -> 1: Baseline (no changes, just sets version)
    0: (workflow) => ({
        ...workflow,
        version: 1,
        metadata: {
            ...workflow.metadata,
            updatedAt: new Date().toISOString(),
        },
    }),

    // EXAMPLE: Version 1 -> 2 (commented out, for reference)
    // 1: (workflow) => ({
    //   ...workflow,
    //   version: 2,
    //   nodes: workflow.nodes.map(node => ({
    //     ...node,
    //     data: {
    //       ...node.data,
    //       // Add new optional field with default
    //       priority: node.data.priority ?? 'normal',
    //     },
    //   })),
    // }),
};

/**
 * Migrates a workflow JSON to the current version
 * @param workflow - The workflow JSON to migrate
 * @returns The migrated workflow at CURRENT_WORKFLOW_VERSION
 */
export function migrateWorkflow(workflow: WorkflowJSON): WorkflowJSON {
    const startVersion = workflow.version ?? 0;

    if (startVersion >= CURRENT_WORKFLOW_VERSION) {
        // Already at or beyond current version, no migration needed
        return workflow;
    }

    let migrated = { ...workflow };

    // Apply each migration in sequence
    for (let v = startVersion; v < CURRENT_WORKFLOW_VERSION; v++) {
        const migrationFn = migrations[v];
        if (migrationFn) {
            console.log(`[WorkflowMigration] Migrating workflow from v${v} to v${v + 1}`);
            migrated = migrationFn(migrated);
        } else {
            console.warn(`[WorkflowMigration] No migration found for v${v}, skipping`);
        }
    }

    return { ...migrated, version: CURRENT_WORKFLOW_VERSION };
}

/**
 * Validates workflow structure (basic checks)
 * @param workflow - The workflow to validate
 * @returns true if valid, throws if invalid
 */
export function validateWorkflow(workflow: WorkflowJSON): boolean {
    if (!workflow.nodes || !Array.isArray(workflow.nodes)) {
        throw new Error('Workflow must have a nodes array');
    }
    if (!workflow.edges || !Array.isArray(workflow.edges)) {
        throw new Error('Workflow must have an edges array');
    }

    // Validate each node has required fields
    for (const node of workflow.nodes) {
        if (!node.id) throw new Error('Each node must have an id');
        if (!node.type) throw new Error(`Node ${node.id} must have a type`);
        if (!node.position) throw new Error(`Node ${node.id} must have a position`);
    }

    // Validate each edge has required fields
    for (const edge of workflow.edges) {
        if (!edge.id) throw new Error('Each edge must have an id');
        if (!edge.source) throw new Error(`Edge ${edge.id} must have a source`);
        if (!edge.target) throw new Error(`Edge ${edge.id} must have a target`);
    }

    return true;
}

/**
 * Prepares workflow for export (sanitizes and sets version)
 * @param workflow - The workflow to export
 * @returns Sanitized workflow JSON ready for export
 */
export function prepareWorkflowForExport(workflow: WorkflowJSON): WorkflowJSON {
    return {
        version: CURRENT_WORKFLOW_VERSION,
        name: workflow.name || 'Untitled Workflow',
        description: workflow.description || '',
        nodes: workflow.nodes.map(node => ({
            id: node.id,
            type: node.type,
            position: node.position,
            data: sanitizeNodeData(node.data),
        })),
        edges: workflow.edges.map(edge => ({
            id: edge.id,
            source: edge.source,
            target: edge.target,
            sourceHandle: edge.sourceHandle,
            targetHandle: edge.targetHandle,
            animated: edge.animated,
        })),
        metadata: {
            ...workflow.metadata,
            updatedAt: new Date().toISOString(),
        },
    };
}

/**
 * Sanitizes node data for export (removes sensitive info)
 */
function sanitizeNodeData(data: any): any {
    if (!data) return {};

    const sanitized = { ...data };

    // Remove sensitive fields
    const sensitiveFields = ['apiKey', 'accessToken', 'refreshToken', 'connectionId', 'credentials'];
    for (const field of sensitiveFields) {
        if (field in sanitized) {
            delete sanitized[field];
        }
        // Also check nested config
        if (sanitized.config && field in sanitized.config) {
            delete sanitized.config[field];
        }
        if (sanitized.config?.mainInputs && field in sanitized.config.mainInputs) {
            delete sanitized.config.mainInputs[field];
        }
    }

    return sanitized;
}
