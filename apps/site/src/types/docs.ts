/**
 * Documentation System Types
 */

interface DocStructure {
  categories: Category[];
}

interface Category {
  name: string;
  order: number;
  items: SidebarItem[];
}

interface SidebarItem {
  title: string;
  path: string;
  order: number;
}

interface DocContent {
  title: string;
  content: string;
  path: string;
  category: string;
  page: string;
  lastUpdated?: string;
}

interface SearchResult {
  title: string;
  path: string;
  excerpt: string;
  category: string;
  score: number;
}

interface DocMetadata {
  title: string;
  description?: string;
  lastUpdated?: string;
  author?: string;
}

// ─── Cloud OS v3 doc types (used by DocsSidebar, DocsIndex, DocsLayout) ──────

export interface DocArticle {
  id: string;
  title: string;
  description?: string;
  category: string;
  order?: number;
  content?: string;
  updatedAt?: string;
}

export interface DocCategory {
  id: string;
  name: string;
  icon?: string;
  order?: number;
}
