import { io, Socket } from 'socket.io-client';
import { Message } from './messageApi';

type MessageCallback = (message: Message) => void;
type TypingCallback = (data: { userId: string; conversationId: number; isTyping: boolean }) => void;
type PresenceCallback = (data: { userId: string; status: 'online' | 'offline' }) => void;
type ReactionCallback = (data: { messageId: number; userId: number; emoji: string }) => void;
type DeleteCallback = (data: { messageId: number; conversationId: number }) => void;
type NotificationCallback = (notification: any) => void;
type ConnectionCallback = (status: 'connected' | 'disconnected', reason?: string) => void;

class WebSocketService {
    private socket: Socket | null = null;
    private messageCallbacks: Set<MessageCallback> = new Set();
    private typingCallbacks: Set<TypingCallback> = new Set();
    private presenceCallbacks: Set<PresenceCallback> = new Set();
    private reactionCallbacks: Set<ReactionCallback> = new Set();
    private deleteCallbacks: Set<DeleteCallback> = new Set();
    private notificationCallbacks: Set<NotificationCallback> = new Set();
    private connectionCallbacks: Set<ConnectionCallback> = new Set();
    private reconnectAttempts = 0;
    private maxReconnectAttempts = 5;
    private currentConversationId: number | null = null;

    /**
     * Connect to the WebSocket server
     */
    connect(): void {
        const token = localStorage.getItem('genofx:token') || localStorage.getItem('genofx:accessToken');

        if (!token) {
            console.warn('No auth token available for WebSocket connection');
            return;
        }

        if (this.socket?.connected) {
            console.log('WebSocket already connected');
            return;
        }

        const resolveSocketUrl = (): string => {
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

        const wsUrl = resolveSocketUrl();

        this.socket = io(wsUrl, {
            auth: { token },
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionAttempts: this.maxReconnectAttempts,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
        });

        this.setupEventListeners();
    }

    private setupEventListeners(): void {
        if (!this.socket) return;

        this.socket.on('connect', () => {
            console.log('WebSocket connected');
            this.reconnectAttempts = 0;
            this.connectionCallbacks.forEach(cb => cb('connected'));

            // Rejoin current conversation if any
            if (this.currentConversationId) {
                this.joinConversation(this.currentConversationId);
            }
        });

        this.socket.on('disconnect', (reason) => {
            console.log('WebSocket disconnected:', reason);
            this.connectionCallbacks.forEach(cb => cb('disconnected', reason));
        });

        this.socket.on('connect_error', (error) => {
            console.error('WebSocket connection error:', error.message);
            this.reconnectAttempts++;
        });

        // Message events
        this.socket.on('newMessage', (message: Message) => {
            console.log('New message received:', message);
            this.messageCallbacks.forEach(cb => cb(message));
        });

        this.socket.on('messageSent', (data: { success: boolean; message: Message }) => {
            if (data.success) {
                console.log('Message sent successfully:', data.message);
            }
        });

        // Typing events
        this.socket.on('typing', (data: { userId: string; conversationId: number; isTyping: boolean }) => {
            this.typingCallbacks.forEach(cb => cb(data));
        });

        // Presence events
        this.socket.on('presence', (data: { userId: string; status: 'online' | 'offline' }) => {
            this.presenceCallbacks.forEach(cb => cb(data));
        });

        // Reaction events
        this.socket.on('reactionAdded', (data: { messageId: number; userId: number; emoji: string }) => {
            this.reactionCallbacks.forEach(cb => cb(data));
        });

        // Delete events
        this.socket.on('messageDeleted', (data: { messageId: number; conversationId: number }) => {
            this.deleteCallbacks.forEach(cb => cb(data));
        });

        // Read receipts
        this.socket.on('messagesRead', (data: { conversationId: number; userId: number }) => {
            console.log('Messages read:', data);
        });

        // Error handling
        this.socket.on('error', (error: { message: string }) => {
            console.error('WebSocket error:', error.message);
        });

        // Notification events
        this.socket.on('notification', (notification: any) => {
            console.log('Notification received:', notification);
            this.notificationCallbacks.forEach(cb => cb(notification));
        });
    }

    /**
     * Disconnect from the WebSocket server
     */
    disconnect(): void {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
    }

    /**
     * Join a conversation room to receive messages
     */
    joinConversation(conversationId: number): void {
        this.currentConversationId = conversationId;
        if (this.socket?.connected) {
            this.socket.emit('joinConversation', conversationId);
        } else {
            // Socket not connected yet — will join on connect event via currentConversationId
            // Also retry joining once the socket connects
            this.socket?.once('connect', () => {
                if (this.currentConversationId === conversationId) {
                    this.socket?.emit('joinConversation', conversationId);
                }
            });
        }
    }

    /**
     * Leave a conversation room
     */
    leaveConversation(conversationId: number): void {
        if (this.currentConversationId === conversationId) {
            this.currentConversationId = null;
        }
        if (this.socket?.connected) {
            this.socket.emit('leaveConversation', conversationId);
        }
    }

    /**
     * Send a message via WebSocket
     */
    sendMessage(conversationId: number, content: string, messageType: string = 'text', attachments: unknown[] = [], replyToId?: number): void {
        if (!this.socket?.connected) {
            console.error('WebSocket not connected');
            return;
        }

        this.socket.emit('sendMessage', {
            conversationId,
            content,
            messageType,
            attachments,
            replyToId
        });
    }

    /**
     * Send typing indicator
     */
    sendTypingIndicator(conversationId: number, isTyping: boolean): void {
        if (this.socket?.connected) {
            this.socket.emit('typing', { conversationId, isTyping });
        }
    }

    /**
     * Mark messages as read
     */
    markRead(conversationId: number): void {
        if (this.socket?.connected) {
            this.socket.emit('markRead', { conversationId });
        }
    }

    /**
     * Add reaction to a message
     */
    addReaction(messageId: number, emoji: string, conversationId: number): void {
        if (this.socket?.connected) {
            this.socket.emit('addReaction', { messageId, emoji, conversationId });
        }
    }

    /**
     * Delete a message
     */
    deleteMessage(messageId: number, conversationId: number): void {
        if (this.socket?.connected) {
            this.socket.emit('deleteMessage', { messageId, conversationId });
        }
    }

    // Callback registration methods
    onMessage(callback: MessageCallback): () => void {
        this.messageCallbacks.add(callback);
        return () => this.messageCallbacks.delete(callback);
    }

    onTyping(callback: TypingCallback): () => void {
        this.typingCallbacks.add(callback);
        return () => this.typingCallbacks.delete(callback);
    }

    onPresence(callback: PresenceCallback): () => void {
        this.presenceCallbacks.add(callback);
        return () => this.presenceCallbacks.delete(callback);
    }

    onReaction(callback: ReactionCallback): () => void {
        this.reactionCallbacks.add(callback);
        return () => this.reactionCallbacks.delete(callback);
    }

    onDelete(callback: DeleteCallback): () => void {
        this.deleteCallbacks.add(callback);
        return () => this.deleteCallbacks.delete(callback);
    }

    onNotification(callback: NotificationCallback): () => void {
        this.notificationCallbacks.add(callback);
        return () => this.notificationCallbacks.delete(callback);
    }

    onConnectionChange(callback: ConnectionCallback): () => void {
        this.connectionCallbacks.add(callback);
        return () => this.connectionCallbacks.delete(callback);
    }

    /**
     * Check if connected
     */
    isConnected(): boolean {
        return this.socket?.connected ?? false;
    }
}

// Export singleton instance
export const websocketService = new WebSocketService();

