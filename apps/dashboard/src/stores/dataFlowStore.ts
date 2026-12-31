/**
 * DataFlow Store
 * 
 * Zustand store for DataFlow (Kanban) plugin state management
 */

import { create } from 'zustand';
import axios from 'axios';

const API_BASE = '/api/dataflow';

interface Card {
  id: string;
  board_id: string;
  column_id: string;
  title: string;
  description?: string;
  position: number;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  assignee_id?: number;
  assignee_username?: string;
  assignee_avatar?: string;
  due_date?: string;
  start_date?: string;
  completed_at?: string;
  tags?: string[];
  custom_fields?: Record<string, any>;
  created_by: number;
  created_by_username?: string;
  created_at: string;
  updated_at: string;
}

interface Comment {
  id: string;
  card_id: string;
  user_id: number;
  content: string;
  parent_id?: string | null;
  mentions?: number[];
  edited: boolean;
  created_at: string;
  updated_at: string;
  username?: string;
  avatar_url?: string;
}

interface Attachment {
  id: string;
  card_id: string;
  file_name: string;
  file_size: number;
  file_type?: string;
  mime_type?: string;
  s3_key: string;
  s3_bucket: string;
  uploaded_by: number;
  uploaded_at: string;
  download_url?: string;
  username?: string;
  avatar_url?: string;
}

interface CardAISuggestions {
  card_id: string;
  board_id: string;
  suggested_tags: Array<{ tag: string; reason: string }>;
  suggested_assignees: Array<{ id: number; username: string; avatar_url?: string; assigned_count: number }>;
  suggested_priority: 'urgent' | 'high' | 'medium' | 'low' | null;
}

type HistoryAction =
  | {
      type: 'move';
      cardId: string;
      fromColumnId: string;
      toColumnId: string;
      fromPosition: number;
      toPosition: number;
    }
  | {
      type: 'update';
      cardId: string;
      previous: Card;
      next: Card;
    };

interface Column {
  id: string;
  board_id: string;
  name: string;
  color: string;
  position: number;
  wip_limit?: number;
  is_default?: boolean;
  is_done_column?: boolean;
  card_count?: number;
}

interface Board {
  id: string;
  workspace_id: number;
  name: string;
  description?: string;
  settings: Record<string, any>;
  visibility: 'private' | 'workspace' | 'public';
  archived: boolean;
  columns?: Column[];
  total_cards?: number;
  completed_cards?: number;
  created_by: number;
  created_by_username?: string;
  created_at: string;
  updated_at: string;
}

interface DataFlowState {
  // State
  boards: Board[];
  currentBoard: Board | null;
  cards: Card[];
  commentsByCard: Record<string, Comment[]>;
  attachmentsByCard: Record<string, Attachment[]>;
  undoStack: HistoryAction[];
  redoStack: HistoryAction[];
  loading: boolean;
  error: string | null;

  // Board actions
  fetchBoards: () => Promise<void>;
  fetchBoard: (boardId: string) => Promise<void>;
  createBoard: (data: Partial<Board>) => Promise<Board>;
  updateBoard: (boardId: string, data: Partial<Board>) => Promise<void>;
  deleteBoard: (boardId: string) => Promise<void>;
  archiveBoard: (boardId: string) => Promise<void>;

  // Column actions
  createColumn: (boardId: string, data: Partial<Column>) => Promise<void>;
  updateColumn: (columnId: string, data: Partial<Column>) => Promise<void>;
  deleteColumn: (columnId: string) => Promise<void>;
  reorderColumns: (boardId: string, columnOrder: string[]) => Promise<void>;

  // Card actions
  fetchCards: (boardId: string, filters?: any) => Promise<void>;
  createCard: (boardId: string, data: Partial<Card>) => Promise<Card>;
  updateCard: (cardId: string, data: Partial<Card>) => Promise<void>;
  moveCard: (cardId: string, columnId: string, position: number) => Promise<void>;
  deleteCard: (cardId: string) => Promise<void>;
  bulkMoveCards: (cardIds: string[], columnId: string) => Promise<void>;
  bulkDeleteCards: (cardIds: string[]) => Promise<void>;
  undoLast: () => Promise<void>;
  redoLast: () => Promise<void>;

  // Comment actions
  fetchCardComments: (cardId: string) => Promise<void>;
  addCardComment: (cardId: string, content: string, parentId?: string, mentions?: number[]) => Promise<void>;
  deleteCardComment: (cardId: string, commentId: string) => Promise<void>;

  // AI suggestions
  getCardAISuggestions: (cardId: string) => Promise<CardAISuggestions>;

  // Attachment actions
  fetchCardAttachments: (cardId: string) => Promise<void>;
  uploadCardAttachment: (cardId: string, file: File) => Promise<void>;
  deleteCardAttachment: (cardId: string, attachmentId: string) => Promise<void>;

  // Import/Export
  exportBoard: (boardId: string) => Promise<void>;
  importBoard: (boardId: string, file: File) => Promise<void>;

  // Utility
  clearError: () => void;
  setCurrentBoard: (board: Board | null) => void;
}

export const useDataFlowStore = create<DataFlowState>((set, get) => {
  const extractUpdateFields = (card: Card) => ({
    title: card.title,
    description: card.description,
    priority: card.priority,
    assignee_id: card.assignee_id,
    due_date: card.due_date,
    start_date: card.start_date,
    tags: card.tags,
    custom_fields: card.custom_fields
  });

  return {
  // Initial state
  boards: [],
  currentBoard: null,
  cards: [],
  commentsByCard: {},
  attachmentsByCard: {},
  undoStack: [],
  redoStack: [],
  loading: false,
  error: null,

  // Board actions
  fetchBoards: async () => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/boards`);
      set({ boards: response.data.data, loading: false });
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch boards', loading: false });
    }
  },

  fetchBoard: async (boardId: string) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/boards/${boardId}`);
      set({ currentBoard: response.data.data, loading: false });
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch board', loading: false });
    }
  },

  createBoard: async (data: Partial<Board>) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.post(`${API_BASE}/boards`, data);
      const newBoard = response.data.data;
      set(state => ({ 
        boards: [...state.boards, newBoard],
        loading: false 
      }));
      return newBoard;
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to create board', loading: false });
      throw error;
    }
  },

  updateBoard: async (boardId: string, data: Partial<Board>) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.patch(`${API_BASE}/boards/${boardId}`, data);
      const updatedBoard = response.data.data;
      set(state => ({
        boards: state.boards.map(b => b.id === boardId ? updatedBoard : b),
        currentBoard: state.currentBoard?.id === boardId ? updatedBoard : state.currentBoard,
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to update board', loading: false });
    }
  },

  deleteBoard: async (boardId: string) => {
    set({ loading: true, error: null });
    try {
      await axios.delete(`${API_BASE}/boards/${boardId}`);
      set(state => ({
        boards: state.boards.filter(b => b.id !== boardId),
        currentBoard: state.currentBoard?.id === boardId ? null : state.currentBoard,
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete board', loading: false });
    }
  },

  archiveBoard: async (boardId: string) => {
    set({ loading: true, error: null });
    try {
      await axios.post(`${API_BASE}/boards/${boardId}/archive`);
      set(state => ({
        boards: state.boards.filter(b => b.id !== boardId),
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to archive board', loading: false });
    }
  },

  // Column actions
  createColumn: async (boardId: string, data: Partial<Column>) => {
    set({ loading: true, error: null });
    try {
      await axios.post(`${API_BASE}/boards/${boardId}/columns`, data);
      await get().fetchBoard(boardId);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to create column', loading: false });
    }
  },

  updateColumn: async (columnId: string, data: Partial<Column>) => {
    set({ loading: true, error: null });
    try {
      await axios.patch(`${API_BASE}/columns/${columnId}`, data);
      if (get().currentBoard) {
        await get().fetchBoard(get().currentBoard!.id);
      }
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to update column', loading: false });
    }
  },

  deleteColumn: async (columnId: string) => {
    set({ loading: true, error: null });
    try {
      await axios.delete(`${API_BASE}/columns/${columnId}`);
      if (get().currentBoard) {
        await get().fetchBoard(get().currentBoard!.id);
      }
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete column', loading: false });
    }
  },

  reorderColumns: async (boardId: string, columnOrder: string[]) => {
    try {
      await axios.post(`${API_BASE}/boards/${boardId}/columns/reorder`, { column_order: columnOrder });
      await get().fetchBoard(boardId);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to reorder columns' });
    }
  },

  // Card actions
  fetchCards: async (boardId: string, filters?: any) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/boards/${boardId}/cards`, { params: filters });
      set({ cards: response.data.data, loading: false });
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch cards', loading: false });
    }
  },

  createCard: async (boardId: string, data: Partial<Card>) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.post(`${API_BASE}/boards/${boardId}/cards`, data);
      const newCard = response.data.data;
      set(state => ({
        cards: [...state.cards, newCard],
        loading: false
      }));
      return newCard;
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to create card', loading: false });
      throw error;
    }
  },

  updateCard: async (cardId: string, data: Partial<Card>) => {
    set({ loading: true, error: null });
    const previous = get().cards.find((card) => card.id === cardId);
    try {
      const response = await axios.patch(`${API_BASE}/cards/${cardId}`, data);
      const updatedCard = response.data.data;
      set(state => ({
        cards: state.cards.map(c => c.id === cardId ? updatedCard : c),
        undoStack: previous
          ? [...state.undoStack, { type: 'update', cardId, previous, next: updatedCard }]
          : state.undoStack,
        redoStack: previous ? [] : state.redoStack,
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to update card', loading: false });
    }
  },

  moveCard: async (cardId: string, columnId: string, position: number) => {
    set({ loading: true, error: null });
    const previous = get().cards.find((card) => card.id === cardId);
    try {
      await axios.post(`${API_BASE}/cards/${cardId}/move`, { column_id: columnId, position });
      // Optimistically update
      set(state => ({
        cards: state.cards.map(c => 
          c.id === cardId ? { ...c, column_id: columnId, position } : c
        ),
        undoStack: previous
          ? [...state.undoStack, {
              type: 'move',
              cardId,
              fromColumnId: previous.column_id,
              toColumnId: columnId,
              fromPosition: previous.position,
              toPosition: position
            }]
          : state.undoStack,
        redoStack: previous ? [] : state.redoStack,
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to move card', loading: false });
      // Refresh cards on error
      if (get().currentBoard) {
        await get().fetchCards(get().currentBoard!.id);
      }
    }
  },

  deleteCard: async (cardId: string) => {
    set({ loading: true, error: null });
    try {
      await axios.delete(`${API_BASE}/cards/${cardId}`);
      set(state => ({
        cards: state.cards.filter(c => c.id !== cardId),
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete card', loading: false });
    }
  },

  bulkMoveCards: async (cardIds, columnId) => {
    set({ loading: true, error: null });
    try {
      await Promise.all(
        cardIds.map((cardId, index) =>
          axios.post(`${API_BASE}/cards/${cardId}/move`, { column_id: columnId, position: index })
        )
      );

      set(state => ({
        cards: state.cards.map(card =>
          cardIds.includes(card.id)
            ? { ...card, column_id: columnId, position: 0 }
            : card
        ),
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to move cards', loading: false });
    }
  },

  bulkDeleteCards: async (cardIds) => {
    set({ loading: true, error: null });
    try {
      await Promise.all(cardIds.map((cardId) => axios.delete(`${API_BASE}/cards/${cardId}`)));
      set(state => ({
        cards: state.cards.filter(c => !cardIds.includes(c.id)),
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete cards', loading: false });
    }
  },

  undoLast: async () => {
    const state = get();
    const last = state.undoStack[state.undoStack.length - 1];
    if (!last) return;

    set({ loading: true, error: null });

    try {
      if (last.type === 'move') {
        await axios.post(`${API_BASE}/cards/${last.cardId}/move`, {
          column_id: last.fromColumnId,
          position: last.fromPosition
        });

        set(current => ({
          cards: current.cards.map(card =>
            card.id === last.cardId
              ? { ...card, column_id: last.fromColumnId, position: last.fromPosition }
              : card
          ),
          undoStack: current.undoStack.slice(0, -1),
          redoStack: [...current.redoStack, last],
          loading: false
        }));
        return;
      }

      if (last.type === 'update') {
        await axios.patch(`${API_BASE}/cards/${last.cardId}`, extractUpdateFields(last.previous));

        set(current => ({
          cards: current.cards.map(card =>
            card.id === last.cardId ? last.previous : card
          ),
          undoStack: current.undoStack.slice(0, -1),
          redoStack: [...current.redoStack, last],
          loading: false
        }));
      }
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to undo last action', loading: false });
    }
  },

  redoLast: async () => {
    const state = get();
    const last = state.redoStack[state.redoStack.length - 1];
    if (!last) return;

    set({ loading: true, error: null });

    try {
      if (last.type === 'move') {
        await axios.post(`${API_BASE}/cards/${last.cardId}/move`, {
          column_id: last.toColumnId,
          position: last.toPosition
        });

        set(current => ({
          cards: current.cards.map(card =>
            card.id === last.cardId
              ? { ...card, column_id: last.toColumnId, position: last.toPosition }
              : card
          ),
          redoStack: current.redoStack.slice(0, -1),
          undoStack: [...current.undoStack, last],
          loading: false
        }));
        return;
      }

      if (last.type === 'update') {
        await axios.patch(`${API_BASE}/cards/${last.cardId}`, extractUpdateFields(last.next));

        set(current => ({
          cards: current.cards.map(card =>
            card.id === last.cardId ? last.next : card
          ),
          redoStack: current.redoStack.slice(0, -1),
          undoStack: [...current.undoStack, last],
          loading: false
        }));
      }
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to redo last action', loading: false });
    }
  },

  // Comment actions
  fetchCardComments: async (cardId) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/cards/${cardId}/comments`);
      set((state) => ({
        commentsByCard: { ...state.commentsByCard, [cardId]: response.data.data || [] },
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch comments', loading: false });
    }
  },

  addCardComment: async (cardId, content, parentId, mentions) => {
    set({ loading: true, error: null });
    try {
      const parsedMentions = mentions || Array.from(content.matchAll(/@(\d+)/g)).map(match => parseInt(match[1], 10));
      const response = await axios.post(`${API_BASE}/cards/${cardId}/comments`, {
        content,
        parent_id: parentId || null,
        mentions: parsedMentions.length ? parsedMentions : undefined
      });

      set((state) => ({
        commentsByCard: {
          ...state.commentsByCard,
          [cardId]: [...(state.commentsByCard[cardId] || []), response.data.data]
        },
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to add comment', loading: false });
    }
  },

  deleteCardComment: async (cardId, commentId) => {
    set({ loading: true, error: null });
    try {
      await axios.delete(`${API_BASE}/cards/${cardId}/comments/${commentId}`);
      set((state) => ({
        commentsByCard: {
          ...state.commentsByCard,
          [cardId]: (state.commentsByCard[cardId] || []).filter(c => c.id !== commentId)
        },
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete comment', loading: false });
    }
  },

  // AI suggestions
  getCardAISuggestions: async (cardId) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/cards/${cardId}/ai-suggestions`);
      set({ loading: false });
      return response.data.data as CardAISuggestions;
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch AI suggestions', loading: false });
      throw error;
    }
  },

  // Attachment actions
  fetchCardAttachments: async (cardId) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/cards/${cardId}/attachments`);
      set((state) => ({
        attachmentsByCard: { ...state.attachmentsByCard, [cardId]: response.data.data || [] },
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to fetch attachments', loading: false });
    }
  },

  uploadCardAttachment: async (cardId, file) => {
    set({ loading: true, error: null });
    try {
      const presign = await axios.post(`${API_BASE}/cards/${cardId}/attachments`, {
        file_name: file.name,
        file_size: file.size,
        mime_type: file.type || 'application/octet-stream'
      });

      const uploadUrl = presign.data.data.upload_url;
      await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream'
        },
        body: file
      });

      await get().fetchCardAttachments(cardId);
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to upload attachment', loading: false });
      return;
    }

    set({ loading: false });
  },

  deleteCardAttachment: async (cardId, attachmentId) => {
    set({ loading: true, error: null });
    try {
      await axios.delete(`${API_BASE}/cards/${cardId}/attachments/${attachmentId}`);
      set((state) => ({
        attachmentsByCard: {
          ...state.attachmentsByCard,
          [cardId]: (state.attachmentsByCard[cardId] || []).filter(a => a.id !== attachmentId)
        },
        loading: false
      }));
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to delete attachment', loading: false });
    }
  },

  // Import/Export
  exportBoard: async (boardId) => {
    set({ loading: true, error: null });
    try {
      const response = await axios.get(`${API_BASE}/boards/${boardId}/export`, {
        responseType: 'blob'
      });

      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dataflow-${boardId}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      set({ loading: false });
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to export board', loading: false });
    }
  },

  importBoard: async (boardId, file) => {
    set({ loading: true, error: null });
    try {
      const csv = await file.text();
      await axios.post(`${API_BASE}/boards/${boardId}/import`, { csv });
      await get().fetchBoard(boardId);
      await get().fetchCards(boardId);
      set({ loading: false });
    } catch (error: any) {
      set({ error: error.response?.data?.message || 'Failed to import board', loading: false });
    }
  },

  // Utility
  clearError: () => set({ error: null }),
  setCurrentBoard: (board: Board | null) => set({ currentBoard: board }),
};
});
