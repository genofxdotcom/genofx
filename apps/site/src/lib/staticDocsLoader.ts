/**
 * Public docs come from the bundled manifest (src/lib/docsManifest.json), built from lumina/docs/*.md by
 * scripts/build-docs-manifest.cjs. Lumina is the only place docs are written and served: each deploy ships the
 * docs it has, so there is no database to keep in step and no request to fail.
 */
import manifest from './docsManifest.json';
import type { DocArticle, DocCategory } from './cms';

const M = manifest as unknown as {
  categories: Array<{ id: string; name: string; icon: string; order: number }>;
  articles: Array<Record<string, any>>;
};

const num = (v: any) => (typeof v === 'number' ? v : Number.parseInt(String(v ?? '0'), 10) || 0);

function toArticle(a: Record<string, any>): DocArticle {
  return {
    id: a.id,
    title: a.title,
    excerpt: a.excerpt || '',
    seoTitle: a.seoTitle,
    seoDescription: a.seoDescription,
    seoKeywords: a.seoKeywords,
    content: a.content || '',
    category: a.category,
    customIcon: a.customIcon && a.customIcon !== 'None' ? a.customIcon : null,
    order: num(a.order),
    updatedAt: a.updatedAt,
    noindex: a.noindex === true || a.noindex === 'True',
  } as DocArticle;
}

export async function getStaticDocCategories(): Promise<DocCategory[]> {
  return [...M.categories]
    .sort((x, y) => num(x.order) - num(y.order))
    .map((c) => ({ id: c.id, name: c.name, icon: c.icon, order: num(c.order) }) as DocCategory);
}

export async function getStaticDocArticles(): Promise<DocArticle[]> {
  return M.articles.map(toArticle).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function getStaticDocArticleBySlug(slug: string): Promise<DocArticle | null> {
  const a = M.articles.find((x) => x.id === slug);
  return a ? toArticle(a) : null;
}
