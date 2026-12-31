import { getBackendUrl } from '@/lib/getBackendUrl';

interface CommunityAuthor {
  name: string;
  handle: string;
  avatar: string;
  verified?: boolean;
}

export interface CommunityPost {
  id: number;
  content: string;
  created_at: string;
  like_count?: number;
  reply_count?: number;
  repost_count?: number;
  view_count?: number;
  reply_to_id?: number | null;
  parent_id?: number | null;
  author: CommunityAuthor;
  media?: { type: string; url: string }[] | null;
}

export interface CommunityProfile {
  id: number;
  name: string;
  handle: string;
  avatar: string;
  bio?: string;
  follower_count?: number;
  following_count?: number;
  post_count?: number;
  verified?: boolean;
}

export async function getExploreFeed(limit = 20, offset = 0): Promise<CommunityPost[]> {
  const res = await fetch(`${getBackendUrl()}/api/community/feed/explore?limit=${limit}&offset=${offset}`);
  if (!res.ok) throw new Error('Failed to load community feed');
  const data = await res.json();
  return data.posts || [];
}

export async function getPost(postId: string): Promise<{ post: CommunityPost; replies: CommunityPost[] }> {
  const res = await fetch(`${getBackendUrl()}/api/community/posts/${postId}`);
  if (!res.ok) throw new Error('Failed to load post');
  const data = await res.json();
  return { post: data.post, replies: data.replies || [] };
}

export async function getUserFeed(handle: string): Promise<{ profile: CommunityProfile; posts: CommunityPost[] }> {
  const clean = handle.replace(/^@/, '');
  const res = await fetch(`${getBackendUrl()}/api/community/feed/user/${encodeURIComponent(clean)}?limit=20&offset=0`);
  if (!res.ok) throw new Error('Failed to load profile');
  const data = await res.json();
  return { profile: data.profile, posts: data.posts || [] };
}

export async function getTrendingHashtags(): Promise<{ tag: string; post_count: number }[]> {
  const res = await fetch(`${getBackendUrl()}/api/community/trending`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.hashtags || data.trends || [];
}

export async function searchCommunity(query: string): Promise<{ posts: CommunityPost[]; users: CommunityProfile[] }> {
  const res = await fetch(`${getBackendUrl()}/api/community/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) return { posts: [], users: [] };
  return await res.json();
}
