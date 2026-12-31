import legalPagesManifest from './legalPagesManifest.json';

export interface LegalPage {
  id: string;
  title: string;
  slug: string;
  content: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  updatedAt: string;
  mdxPath: string;
  noindex?: boolean;
}

/**
 * Get all legal pages from static manifest
 */
async function getLegalPages(): Promise<LegalPage[]> {
  return legalPagesManifest.pages || [];
}

/**
 * Get a specific legal page by slug
 */
export async function getLegalPageBySlug(slug: string): Promise<LegalPage | null> {
  const pages = await getLegalPages();
  return pages.find(p => p.slug === slug) || null;
}

/**
 * Get legal page by ID
 */
async function getLegalPageById(id: string): Promise<LegalPage | null> {
  const pages = await getLegalPages();
  return pages.find(p => p.id === id) || null;
}
