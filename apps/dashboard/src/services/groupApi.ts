import { api } from "./api";

export interface Group {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  banner_url: string | null;
  created_by: number;
  member_count: number;
  post_count: number;
  is_public: boolean;
  rules: any[];
  tags: string[];
  created_at: string;
  updated_at: string;
  creator_name?: string;
  creator_avatar?: string;
}

interface GroupMember {
  id: number;
  username: string;
  full_name: string;
  avatar_url: string | null;
  handle: string;
  role: string;
  joined_at: string;
}

export const groupApi = {
  list: async (params?: { limit?: number; offset?: number; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.append("limit", String(params.limit));
    if (params?.offset) query.append("offset", String(params.offset));
    if (params?.search) query.append("search", params.search);
    const res = await api.get(`/groups?${query.toString()}`);
    return res.data;
  },

  get: async (slug: string) => {
    const res = await api.get(`/groups/${slug}`);
    return res.data;
  },

  create: async (data: { name: string; slug: string; description?: string; icon_url?: string; banner_url?: string; is_public?: boolean; tags?: string[] }) => {
    const res = await api.post("/groups", data);
    return res.data;
  },

  update: async (id: number, data: Partial<Group>) => {
    const res = await api.put(`/groups/${id}`, data);
    return res.data;
  },

  join: async (id: number) => {
    const res = await api.post(`/groups/${id}/join`);
    return res.data;
  },

  leave: async (id: number) => {
    const res = await api.post(`/groups/${id}/leave`);
    return res.data;
  },

  getMembers: async (id: number) => {
    const res = await api.get(`/groups/${id}/members`);
    return res.data;
  },

  getPosts: async (id: number, params?: { limit?: number; offset?: number; sort?: string }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.append("limit", String(params.limit));
    if (params?.offset) query.append("offset", String(params.offset));
    if (params?.sort) query.append("sort", params.sort);
    const res = await api.get(`/groups/${id}/posts?${query.toString()}`);
    return res.data;
  },

  createPost: async (id: number, data: { content: string; media?: any[] }) => {
    const res = await api.post(`/groups/${id}/posts`, data);
    return res.data;
  },
};