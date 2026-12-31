/**
 * useWorkflowSocket Hook
 * 
 * Subscribe to real-time workflow execution updates via WebSocket.
 * Use this hook in components that need live updates during workflow runs.
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

// Simple token retrieval that matches useAuthFetch logic
const getToken = async () => {
    return localStorage.getItem("genofx:token");
};

const resolveSocketUrl = () => {
    const raw = String(import.meta.env.VITE_API_BASE || '').trim();
    if (!raw) return 'https://api.genofx.com';

    try {
        const normalized = raw.startsWith('http://') || raw.startsWith('https://')
            ? raw
            : `https://${raw}`;
        const parsed = new URL(normalized);
        return parsed.origin;
    } catch {
        return 'https://api.genofx.com';
    }
};

const SOCKET_URL = resolveSocketUrl();

// Event types
export interface NodeEvent {
    workflowId: string;
    runId: string;
    nodeId: string;
    nodeType?: string;
    startedAt?: string;
    durationMs?: number;
    error?: string;
}

export interface RunEvent {
    workflowId: string;
    runId: string;
    workflowName?: string;
    status?: 'running' | 'completed' | 'failed';
    startedAt?: string;
    durationMs?: number;
    error?: string;
}

export interface ExecutionLog {
    workflowId: string;
    runId: string;
    log: {
        level: 'info' | 'warn' | 'error';
        message: string;
        timestamp: string;
    };
}

export interface WorkflowSocketState {
    isConnected: boolean;
    currentRunId: string | null;
    nodeStatuses: Record<string, 'pending' | 'running' | 'completed' | 'failed'>;
    logs: ExecutionLog['log'][];
    runStatus: 'idle' | 'running' | 'completed' | 'failed';
    error: string | null;
}

interface UseWorkflowSocketOptions {
    workflowId: string;
    onRunStarted?: (event: RunEvent) => void;
    onRunCompleted?: (event: RunEvent) => void;
    onRunFailed?: (event: RunEvent) => void;
    onNodeStarted?: (event: NodeEvent) => void;
    onNodeCompleted?: (event: NodeEvent) => void;
    onNodeFailed?: (event: NodeEvent) => void;
    onLog?: (log: ExecutionLog['log']) => void;
}

export function useWorkflowSocket(options: UseWorkflowSocketOptions) {
    const { workflowId, onRunStarted, onRunCompleted, onRunFailed, onNodeStarted, onNodeCompleted, onNodeFailed, onLog } = options;
    const socketRef = useRef<Socket | null>(null);

    const [state, setState] = useState<WorkflowSocketState>({
        isConnected: false,
        currentRunId: null,
        nodeStatuses: {},
        logs: [],
        runStatus: 'idle',
        error: null
    });

    // Connect to socket
    useEffect(() => {
        const connect = async () => {
            const token = await getToken();
            if (!token) return;

            const socket = io(SOCKET_URL, {
                auth: { token },
                transports: ['websocket', 'polling']
            });

            socket.on('connect', () => {
                setState(prev => ({ ...prev, isConnected: true }));
                // Subscribe to workflow updates
                socket.emit('subscribeWorkflow', { workflowId });
            });

            socket.on('disconnect', () => {
                setState(prev => ({ ...prev, isConnected: false }));
            });

            // Run events
            socket.on('runStarted', (event: RunEvent) => {
                setState(prev => ({
                    ...prev,
                    currentRunId: event.runId,
                    runStatus: 'running',
                    nodeStatuses: {},
                    logs: [],
                    error: null
                }));
                onRunStarted?.(event);
            });

            socket.on('runCompleted', (event: RunEvent) => {
                setState(prev => ({
                    ...prev,
                    runStatus: 'completed'
                }));
                onRunCompleted?.(event);
            });

            socket.on('runFailed', (event: RunEvent) => {
                setState(prev => ({
                    ...prev,
                    runStatus: 'failed',
                    error: event.error || 'Workflow execution failed'
                }));
                onRunFailed?.(event);
            });

            // Node events
            socket.on('nodeStarted', (event: NodeEvent) => {
                setState(prev => ({
                    ...prev,
                    nodeStatuses: {
                        ...prev.nodeStatuses,
                        [event.nodeId]: 'running'
                    }
                }));
                onNodeStarted?.(event);
            });

            socket.on('nodeCompleted', (event: NodeEvent) => {
                setState(prev => ({
                    ...prev,
                    nodeStatuses: {
                        ...prev.nodeStatuses,
                        [event.nodeId]: 'completed'
                    }
                }));
                onNodeCompleted?.(event);
            });

            socket.on('nodeFailed', (event: NodeEvent) => {
                setState(prev => ({
                    ...prev,
                    nodeStatuses: {
                        ...prev.nodeStatuses,
                        [event.nodeId]: 'failed'
                    }
                }));
                onNodeFailed?.(event);
            });

            // Execution logs
            socket.on('executionLog', (event: ExecutionLog) => {
                setState(prev => ({
                    ...prev,
                    logs: [...prev.logs, event.log]
                }));
                onLog?.(event.log);
            });

            socketRef.current = socket;
        };

        connect();

        return () => {
            if (socketRef.current) {
                socketRef.current.emit('unsubscribeWorkflow', { workflowId });
                socketRef.current.disconnect();
                socketRef.current = null;
            }
        };
    }, [workflowId]);

    // Reset state when workflow changes
    useEffect(() => {
        setState({
            isConnected: state.isConnected,
            currentRunId: null,
            nodeStatuses: {},
            logs: [],
            runStatus: 'idle',
            error: null
        });
    }, [workflowId]);

    // Subscribe to a specific run
    const subscribeToRun = useCallback((runId: string) => {
        if (socketRef.current) {
            socketRef.current.emit('subscribeWorkflow', { runId });
            setState(prev => ({ ...prev, currentRunId: runId }));
        }
    }, []);

    // Reset state (e.g., before starting a new run)
    const reset = useCallback(() => {
        setState(prev => ({
            ...prev,
            nodeStatuses: {},
            logs: [],
            runStatus: 'idle',
            error: null
        }));
    }, []);

    // Refresh logs (Fetch latest state from backend)
    const refreshLogs = useCallback(async () => {
        if (!state.currentRunId) return;

        try {
            const token = await getToken();
            const workspaceId = localStorage.getItem('genofx:current_workspace_id');
            if (!workspaceId) return;

            const params = new URLSearchParams({
                workspaceId,
                limit: '50'
            });

            const res = await fetch(`${SOCKET_URL}/api/workflows/${workflowId}/runs?${params.toString()}`, {
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                }
            });

            if (res.ok) {
                const data = await res.json();
                const runs = Array.isArray(data?.runs) ? data.runs : [];
                const run = runs.find((entry: any) => String(entry?.id) === String(state.currentRunId));
                if (run && run.logs) {
                    setState(prev => ({
                        ...prev,
                        logs: run.logs.map((l: any) => l.log || l),
                        runStatus: run.status,
                        nodeStatuses: run.nodeStates || {}
                    }));
                }
            }
        } catch (error) {
            console.error("Failed to refresh logs:", error);
        }
    }, [workflowId, state.currentRunId]);

    return {
        ...state,
        subscribeToRun,
        reset,
        refreshLogs
    };
}
