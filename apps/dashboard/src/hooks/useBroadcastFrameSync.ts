import { useCallback, useEffect, useRef } from 'react';

/**
 * Hook for syncing frames data across browser tabs using BroadcastChannel API
 * Broadcasts frame events to other tabs for real-time sync
 */

const BROADCAST_CHANNEL_NAME = 'genofx:frames:sync';

export interface FrameSyncMessage {
    type: 'FRAME_CREATED' | 'FRAME_UPDATED' | 'FRAME_DELETED' | 'FRAMES_RELOADED';
    frameId?: string;
    data?: any;
    timestamp: number;
    tabId: string;
}

// Generate unique tab ID on module load
const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

export const useBroadcastFrameSync = (
    onMessage: (message: FrameSyncMessage) => void
) => {
    const channelRef = useRef<BroadcastChannel | null>(null);
    const onMessageRef = useRef(onMessage);

    useEffect(() => {
        onMessageRef.current = onMessage;
    }, [onMessage]);

    // Initialize BroadcastChannel on mount
    useEffect(() => {
        try {
            channelRef.current = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
            console.log('[useBroadcastFrameSync] BroadcastChannel initialized', TAB_ID);

            const handleMessage = (event: MessageEvent<FrameSyncMessage>) => {
                // Ignore messages from this tab
                if (event.data.tabId === TAB_ID) {
                    return;
                }

                console.log('[useBroadcastFrameSync] Received message from another tab:', event.data);
                onMessageRef.current(event.data);
            };

            channelRef.current.addEventListener('message', handleMessage);

            return () => {
                if (channelRef.current) {
                    channelRef.current.removeEventListener('message', handleMessage);
                    channelRef.current.close();
                    channelRef.current = null;
                }
            };
        } catch (error) {
            console.warn('[useBroadcastFrameSync] BroadcastChannel not supported, falling back to window events', error);
            // BroadcastChannel is not supported, use window events as fallback
            // The specific frame events (GENOFX_FRAME_CREATED, etc.) will still work
        }
    }, []);

    // Function to broadcast a message to other tabs
    const broadcast = useCallback((message: Omit<FrameSyncMessage, 'tabId' | 'timestamp'>) => {
        if (channelRef.current) {
            const fullMessage: FrameSyncMessage = {
                ...message,
                tabId: TAB_ID,
                timestamp: Date.now(),
            };
            try {
                channelRef.current.postMessage(fullMessage);
                console.log('[useBroadcastFrameSync] Broadcasted message:', fullMessage);
            } catch (error) {
                console.error('[useBroadcastFrameSync] Failed to broadcast message:', error);
            }
        }
    }, []);

    return { broadcast, tabId: TAB_ID };
};


