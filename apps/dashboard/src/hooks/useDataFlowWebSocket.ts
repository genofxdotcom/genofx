/**
 * WebSocket Hook for DataFlow
 * 
 * Real-time synchronization for Kanban board updates
 */

import { useEffect, useRef, useCallback, useState } from 'react';
import { useDataFlowStore } from '../stores/dataFlowStore';
import { io, Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

interface RealtimeUpdate {
  type: 'cardMoved' | 'cardUpdated' | 'cardCreated' | 'cardDeleted' | 'commentAdded' | 'attachmentAdded';
  userId: string;
  timestamp: string;
  data: any;
}

export const useDataFlowWebSocket = (boardId?: string) => {
  const { cards, updateCard, deleteCard, createCard, addCardComment, uploadCardAttachment } = useDataFlowStore();
  const socketRef = useRef<Socket | null>(null);
  const [activeUsers, setActiveUsers] = useState<number>(0);
  const [updates, setUpdates] = useState<RealtimeUpdate[]>([]);

  // Initialize WebSocket connection
  useEffect(() => {
    if (socketInstance) {
      socketRef.current = socketInstance;
    } else {
      const socket = io(import.meta.env.VITE_API_BASE || window.location.origin, {
        auth: {
          token: localStorage.getItem('authToken')
        },
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        reconnectionAttempts: 5
      });

      socket.on('connect', () => {
        console.log('[DataFlow WebSocket] Connected:', socket.id);
      });

      socket.on('disconnect', () => {
        console.log('[DataFlow WebSocket] Disconnected');
        setActiveUsers(0);
      });

      socket.on('connect_error', (error) => {
        console.error('[DataFlow WebSocket] Connection error:', error);
      });

      socketInstance = socket;
      socketRef.current = socket;
    }

    return () => {
      // Keep connection alive - don't disconnect on unmount
    };
  }, []);

  // Subscribe to board updates
  useEffect(() => {
    if (!boardId || !socketRef.current) return;

    const socket = socketRef.current;

    console.log(`[DataFlow WebSocket] Joining board ${boardId}`);
    socket.emit('dataflow:joinBoard', boardId);

    // User presence events
    const handleUserJoined = (data: any) => {
      console.log('[DataFlow] User joined board:', data.userId);
      setActiveUsers(prev => prev + 1);
    };

    const handleUserLeft = (data: any) => {
      console.log('[DataFlow] User left board:', data.userId);
      setActiveUsers(prev => Math.max(0, prev - 1));
    };

    // Card events
    const handleCardMoved = (data: any) => {
      console.log('[DataFlow] Card moved in real-time:', data);
      updateCard(data.cardId, {
        column_id: data.toColumnId,
        position: data.position
      });
      setUpdates(prev => [...prev, { 
        type: 'cardMoved', 
        userId: data.movedBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    const handleCardUpdated = (data: any) => {
      console.log('[DataFlow] Card updated in real-time:', data);
      updateCard(data.cardId, data.updates);
      setUpdates(prev => [...prev, { 
        type: 'cardUpdated', 
        userId: data.updatedBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    const handleCardCreated = (data: any) => {
      console.log('[DataFlow] Card created in real-time:', data);
      createCard(data.card.board_id, data.card);
      setUpdates(prev => [...prev, { 
        type: 'cardCreated', 
        userId: data.createdBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    const handleCardDeleted = (data: any) => {
      console.log('[DataFlow] Card deleted in real-time:', data);
      deleteCard(data.cardId);
      setUpdates(prev => [...prev, { 
        type: 'cardDeleted', 
        userId: data.deletedBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    // Bulk operation events
    const handleBulkCardsMoved = (data: any) => {
      console.log('[DataFlow] Bulk cards moved:', data.cardIds.length);
      data.cardIds.forEach((cardId: string) => {
        const card = cards.find(c => c.id === cardId);
        if (card) {
          updateCard(cardId, {
            column_id: data.targetColumnId
          });
        }
      });
    };

    const handleBulkCardsDeleted = (data: any) => {
      console.log('[DataFlow] Bulk cards deleted:', data.cardIds.length);
      data.cardIds.forEach((cardId: string) => {
        deleteCard(cardId);
      });
    };

    // Comment event
    const handleCommentAdded = (data: any) => {
      console.log('[DataFlow] Comment added in real-time:', data);
      setUpdates(prev => [...prev, { 
        type: 'commentAdded', 
        userId: data.addedBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    // Attachment event
    const handleAttachmentAdded = (data: any) => {
      console.log('[DataFlow] Attachment added in real-time:', data);
      setUpdates(prev => [...prev, { 
        type: 'attachmentAdded', 
        userId: data.addedBy, 
        timestamp: data.timestamp,
        data 
      }]);
    };

    // Error handler
    const handleError = (data: any) => {
      console.error('[DataFlow] WebSocket error:', data.message);
    };

    // Register all event listeners
    socket.on('dataflow:userJoined', handleUserJoined);
    socket.on('dataflow:userLeft', handleUserLeft);
    socket.on('dataflow:cardMoved', handleCardMoved);
    socket.on('dataflow:cardUpdated', handleCardUpdated);
    socket.on('dataflow:cardCreated', handleCardCreated);
    socket.on('dataflow:cardDeleted', handleCardDeleted);
    socket.on('dataflow:bulkCardsMoved', handleBulkCardsMoved);
    socket.on('dataflow:bulkCardsDeleted', handleBulkCardsDeleted);
    socket.on('dataflow:commentAdded', handleCommentAdded);
    socket.on('dataflow:attachmentAdded', handleAttachmentAdded);
    socket.on('dataflow:error', handleError);

    return () => {
      socket.off('dataflow:userJoined', handleUserJoined);
      socket.off('dataflow:userLeft', handleUserLeft);
      socket.off('dataflow:cardMoved', handleCardMoved);
      socket.off('dataflow:cardUpdated', handleCardUpdated);
      socket.off('dataflow:cardCreated', handleCardCreated);
      socket.off('dataflow:cardDeleted', handleCardDeleted);
      socket.off('dataflow:bulkCardsMoved', handleBulkCardsMoved);
      socket.off('dataflow:bulkCardsDeleted', handleBulkCardsDeleted);
      socket.off('dataflow:commentAdded', handleCommentAdded);
      socket.off('dataflow:attachmentAdded', handleAttachmentAdded);
      socket.off('dataflow:error', handleError);
      socket.emit('dataflow:leaveBoard', boardId);
    };
  }, [boardId, cards]);

  // Emit card move
  const emitCardMove = useCallback((cardId: string, fromColumnId: string, toColumnId: string, position: number) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:cardMoved', {
        boardId,
        cardId,
        fromColumnId,
        toColumnId,
        position
      });
    }
  }, [boardId]);

  // Emit card update
  const emitCardUpdate = useCallback((cardId: string, updates: any) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:cardUpdated', {
        boardId,
        cardId,
        updates
      });
    }
  }, [boardId]);

  // Emit card creation
  const emitCardCreated = useCallback((card: any) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:cardCreated', {
        boardId,
        card
      });
    }
  }, [boardId]);

  // Emit card deletion
  const emitCardDeleted = useCallback((cardId: string) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:cardDeleted', {
        boardId,
        cardId
      });
    }
  }, [boardId]);

  // Emit bulk move
  const emitBulkMove = useCallback((cardIds: string[], targetColumnId: string) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:bulkCardsMoved', {
        boardId,
        cardIds,
        targetColumnId
      });
    }
  }, [boardId]);

  // Emit bulk delete
  const emitBulkDelete = useCallback((cardIds: string[]) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:bulkCardsDeleted', {
        boardId,
        cardIds
      });
    }
  }, [boardId]);

  // Emit comment added
  const emitCommentAdded = useCallback((cardId: string, comment: any) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:commentAdded', {
        boardId,
        cardId,
        comment
      });
    }
  }, [boardId]);

  // Emit attachment added
  const emitAttachmentAdded = useCallback((cardId: string, attachment: any) => {
    if (socketRef.current?.connected && boardId) {
      socketRef.current.emit('dataflow:attachmentAdded', {
        boardId,
        cardId,
        attachment
      });
    }
  }, [boardId]);

  return {
    socket: socketRef.current,
    activeUsers,
    updates,
    clearUpdates: () => setUpdates([]),
    emitCardMove,
    emitCardUpdate,
    emitCardCreated,
    emitCardDeleted,
    emitBulkMove,
    emitBulkDelete,
    emitCommentAdded,
    emitAttachmentAdded,
    isConnected: socketRef.current?.connected || false
  };
};

export const getWebSocket = () => {
  return socketInstance;
};

const disconnectWebSocket = () => {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
};
