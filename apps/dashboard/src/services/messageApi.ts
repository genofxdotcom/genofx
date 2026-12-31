import { api } from "./api";

interface Conversation {
    id: number;
    type: "direct" | "channel" | "bot";
    name?: string;
    description?: string;
    workspace_id?: number;
    avatar_url?: string;
    created_at: string;
    updated_at: string;
    role?: string;
    muted?: boolean;
    last_read_at?: string;
    unread_count: number;
    last_message?: {
        id: number;
        content: string;
        sender_id: number;
        created_at: string;
    };
    other_user?: {
        id: number;
        username: string;
        full_name?: string;
        avatar_url?: string;
    };
    member_count: number;
    members?: Array<{
        id: number;
        username: string;
        full_name?: string;
        avatar_url?: string;
        role: string;
    }>;
}

export interface Message {
    id: number;
    conversation_id: number;
    sender_id: number;
    content: string;
    message_type: "text" | "image" | "file" | "system";
    reply_to_id?: number;
    edited_at?: string;
    deleted_at?: string;
    created_at: string;
    sender?: {
        id: number;
        username: string;
        full_name?: string;
        avatar_url?: string;
    };
    reactions?: Array<{ emoji: string; user_id: number }>;
    attachments?: Array<{
        id: number;
        file_url: string;
        file_name: string;
        file_type: string;
        file_size: number;
    }>;
    read_by?: number[];
    is_own?: boolean;
}

interface User {
    id: number;
    username: string;
    full_name?: string;
    avatar_url?: string;
}

// Get all conversations
const getConversations = async (): Promise<Conversation[]> => {
    const response = await api.get("/messages/conversations");
    return response.data.conversations || [];
};

// Get single conversation
const getConversation = async (id: number): Promise<Conversation | null> => {
    const response = await api.get(`/messages/conversations/${id}`);
    return response.data.conversation || null;
};

// Create DM
const createDM = async (userId: number): Promise<Conversation> => {
    const response = await api.post("/messages/conversations/dm", { userId });
    return response.data.conversation;
};

// Create channel
const createChannel = async (
    workspaceId: number,
    name: string,
    description?: string,
    memberIds?: number[]
): Promise<Conversation> => {
    const response = await api.post("/messages/conversations/channel", {
        workspaceId,
        name,
        description,
        memberIds,
    });
    return response.data.conversation;
};

// Get messages (paginated)
const getMessages = async (
    conversationId: number,
    options?: { limit?: number; before?: number | string }
): Promise<{ messages: Message[]; hasMore: boolean; nextCursor?: string | null }> => {
    const params = new URLSearchParams();
    if (options?.limit) params.append("limit", options.limit.toString());
    if (options?.before) params.append("before", String(options.before));

    const response = await api.get(
        `/messages/conversations/${conversationId}/messages?${params.toString()}`
    );
    return response.data;
};

// Send message with retry logic and exponential backoff
const sendMessage = async (
    conversationId: number,
    content: string,
    attachments?: Array<{
        file_url: string;
        file_name: string;
        file_type: string;
        file_size: number;
    }>,
    replyToId?: number,
    retries = 3
): Promise<Message> => {
    const requestId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    for (let attempt = 0; attempt < retries; attempt++) {
        try {
            const response = await api.post(
                `/messages/conversations/${conversationId}/messages`,
                { 
                    content, 
                    attachments, 
                    replyToId,
                    timestamp: new Date().toISOString()
                },
                {
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Request-ID': requestId
                    }
                }
            );
            return response.data.message;
        } catch (error: any) {
            const isLastAttempt = attempt === retries - 1;
            const statusCode = error?.response?.status;
            
            // Don't retry on 4xx errors (except 429 and 503)
            if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429 && statusCode !== 503) {
                throw error;
            }
            
            if (isLastAttempt) {
                throw error;
            }
            
            // Exponential backoff: 1s, 2s, 4s
            const delayMs = Math.pow(2, attempt) * 1000;
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }
    }
    
    throw new Error('Failed to send message after retries');
};

// Edit message
const editMessage = async (
    messageId: number,
    content: string
): Promise<Message> => {
    const response = await api.put(`/messages/${messageId}`, { content });
    return response.data.message;
};

// Delete message
const deleteMessage = async (messageId: number): Promise<boolean> => {
    const response = await api.delete(`/messages/${messageId}`);
    return response.data.success;
};

// Add reaction
const addReaction = async (
    messageId: number,
    emoji: string
): Promise<boolean> => {
    const response = await api.post(`/messages/${messageId}/reactions`, { emoji });
    return response.data.success;
};

// Remove reaction
const removeReaction = async (
    messageId: number,
    emoji: string
): Promise<boolean> => {
    const response = await api.delete(`/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
    return response.data.success;
};

// Mark as read
const markAsRead = async (conversationId: number): Promise<void> => {
    await api.post(`/messages/conversations/${conversationId}/read`);
};

// Search messages
const searchMessages = async (
    query: string,
    limit?: number
): Promise<Array<{
    id: number;
    content: string;
    created_at: string;
    conversation_id: number;
    conversation_type: string;
    conversation_name?: string;
    sender?: { id: number; username: string; full_name?: string };
}>> => {
    const params = new URLSearchParams({ q: query });
    if (limit) params.append("limit", limit.toString());

    const response = await api.get(`/messages/search?${params.toString()}`);
    return response.data.results || [];
};

// Get available users for DM
const getAvailableUsers = async (): Promise<User[]> => {
    const response = await api.get("/messages/users");
    return response.data.users || [];
};

// Search users by username for new chat
const searchUsersByUsername = async (query: string): Promise<User[]> => {
    if (!query || query.trim().length < 1) return [];
    const response = await api.get(`/messages/users/search?q=${encodeURIComponent(query)}`);
    return response.data.users || [];
};

// Add member to channel
const addMember = async (
    conversationId: number,
    userId: number
): Promise<boolean> => {
    const response = await api.post(`/messages/conversations/${conversationId}/members`, { userId });
    return response.data.success;
};

// Remove member from channel
const removeMember = async (
    conversationId: number,
    userId: number
): Promise<boolean> => {
    const response = await api.delete(`/messages/conversations/${conversationId}/members/${userId}`);
    return response.data.success;
};

// Leave conversation
const leaveConversation = async (conversationId: number): Promise<boolean> => {
    const response = await api.post(`/messages/conversations/${conversationId}/leave`);
    return response.data.success;
};

// Mute/unmute conversation
const toggleMute = async (
    conversationId: number,
    muted: boolean
): Promise<boolean> => {
    const response = await api.post(`/messages/conversations/${conversationId}/mute`, { muted });
    return response.data.success;
};
// Delete conversation
const deleteConversation = async (conversationId: number): Promise<boolean> => {
    const response = await api.delete(`/messages/conversations/${conversationId}`);
    return response.data.success;
};

// Clear conversation history
const clearConversation = async (conversationId: number): Promise<boolean> => {
    const response = await api.delete(`/messages/conversations/${conversationId}/messages`);
    return response.data.success;
};
