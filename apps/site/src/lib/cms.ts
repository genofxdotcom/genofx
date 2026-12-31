export type BlogPost = {
  id: string;
  title: string;
  excerpt: string;
  date: string;
  author: string;
  category: string;
  image?: string;
  content: string;
  order?: number;
  mdxPath?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string | string[];
  canonical?: string;
  ogImage?: string;
  noindex?: boolean;
};

export type DocCategory = {
  id: string;
  name: string;
  icon: string;
  customIcon?: string | null;
  order?: number; // Explicitly defined order
};

export type DocArticle = {
  id: string;
  title: string;
  excerpt: string;
  category: string;
  icon?: string | null;
  customIcon?: string | null;
  order?: number;
  updatedAt: string;
  content: string;
  mdxPath?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string | string[];
  canonical?: string;
  ogImage?: string;
  noindex?: boolean;
};

type EventItem = {
  id: string;
  title: string;
  date: string;
  location?: string;
  type?: string;
  content: string;
};

type PricingPlanData = {
  id: string;
  name: string;
  price: string;
  period: string;
  description: string;
  features: string[];
  cta: { label: string; href: string };
  popular: boolean;
  comingSoon?: boolean;
  comingSoonLabel?: string;
  icon?: string;
  iconType?: 'lucide' | 'custom';
  iconColor?: string;
};

type FeatureRow = {
  name: string;
  description?: string;
  values: Record<string, boolean | string>;
};

type TableSection = {
  title: string;
  items: FeatureRow[];
};

export type PricingData = {
  hero: { title: string; subtitle: string; description: string };
  meta: { title: string; description: string };
  mode: 'active' | 'coming_soon' | 'message';
  message?: string;
  plans: PricingPlanData[];
  comparisonTable: TableSection[];

  // Backwards compatibility / Legacy fields if needed to avoid crash during transition
  trustBadges?: any;
  featureList?: any;
  matrix?: any;
  enabled?: boolean;
  ctaComingSoon?: boolean;
};

export type PageSEO = {
  title?: string;
  description?: string;
  keywords?: string | string[];
  canonical?: string;
  ogImage?: string;
  noindex?: boolean;
};

type IntegrationApp = {
  id: string;
  name: string;
  icon?: string;
  icon_type?: 'svg_code' | 'url';
  icon_svg?: string | null;
  icon_url?: string | null;
  description: string;
  category: string;
  maintenance_mode?: boolean;
  app_mode?: string;
  authType?: "oauth2" | "api_key";
  connected?: boolean;
  rating?: number;
  installs?: number;
};

type GenOfXApp = {
  app_id: string;
  id?: string;
  name: string;
  category: string;
  description: string;
  /** Plain-text short description (max 160 chars) for cards and SEO */
  short_description?: string;
  icon_url?: string;
  icon_svg?: string;
  icon_type?: "url" | "svg_code";
  order?: number;
  enabled?: boolean;
  maintenance_mode?: boolean;
  app_mode?: string;
  type?: string;
  is_manual?: boolean; // true = user-installed, false = system app
  // New fields from GenofX Apps system
  screenshots?: Array<{
    id: string;
    filePath: string;
    thumbnailPath?: string;
    caption?: string;
    order: number;
    fileSize?: number;
    dimensions?: { width: number; height: number };
    uploadedAt?: string;
  }>;
  descriptionMdx?: string;
  icon?: {
    format: "svg_code" | "svg_file" | "png" | "jpg" | "webp";
    svgCode?: string;
    filePath?: string;
    backgroundColor?: string;
    sources?: {
      primary?: string;
      small?: string;
      large?: string;
    };
  };
  features?: string[];
  useCases?: string[];
  developer?: string;
  version?: string;
  docsUrl?: string;
  supportEmail?: string;
  isPublished?: boolean;
  isFeatured?: boolean;
  minPlan?: string;
  rating?: number;
  installCount?: number;
};

import { getConfig } from './configLoader';
import { normalizeIconFields } from './iconNormalization';

// API Configuration — resolved at request time (not module load time)
// so it works regardless of whether the backend config cache has been populated yet.
function getApiBaseUrl(): string {
  return (
    import.meta.env.VITE_BACKEND_URL ||
    getConfig('VITE_BACKEND_URL') ||
    getConfig('apiUrl') ||
    'https://api.genofx.com'
  );
}

// Docs/blog/changelog live in D1, served by the edge worker (not the RDS backend).
const CONTENT_WORKER = 'https://genofx-healthcheck.genofx.workers.dev';

async function fetchAPI(endpoint: string) {
  // Route CMS content (docs/blog/changelog/categories/page/seo) to the D1 worker;
  // everything else stays on the RDS-backed API.
  const isContent = /^\/content\/(doc|docs|blog|changelog|categories|page|seo)/.test(endpoint);
  const baseUrl = isContent ? CONTENT_WORKER : getApiBaseUrl();

  const fullUrl = endpoint.startsWith('http') ? endpoint : `${baseUrl}${endpoint}`;
  
  try {
    const res = await fetch(fullUrl);
    if (!res.ok) {
      console.error(`[CMS] fetchAPI failed for ${fullUrl}: ${res.status} ${res.statusText}`);
      return null;
    }
    return res.json();
  } catch (err) {
    console.error(`[CMS] fetchAPI network error for ${fullUrl}:`, err);
    return null;
  }
}

// Helper to map DynamoDB item to BlogPost
function mapBlogPost(item: any): BlogPost {
  const data = item.data;
  return {
    id: item.PK.replace('BLOG#', ''),
    title: data.title || '',
    excerpt: data.excerpt || '',
    date: data.date || item.createdAt || '',
    author: data.author || '',
    category: data.category || 'General',
    image: data.image,
    content: data.content || '',
    order: data.order,
    seoTitle: data.seoTitle,
    seoDescription: data.seoDescription,
    seoKeywords: data.seoKeywords,
    canonical: data.canonical,
    ogImage: data.ogImage,
    noindex: data.noindex
  };
}

// Blog Functions
export async function getBlogPosts(): Promise<BlogPost[]> {
  // Try new direct blog API first, fallback to CMS content API
  try {
    const res = await fetchAPI('/api/blog');
    if (res && res.posts && Array.isArray(res.posts)) {
      return res.posts.map((post: any) => ({
        id: post.slug || String(post.id),
        title: post.title || '',
        excerpt: post.excerpt || '',
        date: post.published_at || post.date_created || '',
        author: post.author || 'GenofX Team',
        category: post.category || 'General',
        image: post.cover_image
          ? (post.cover_image.startsWith('http') ? post.cover_image : `https://cms-corp.genofx.com/assets/${post.cover_image}`)
          : undefined,
        content: post.content || '',
        tags: post.tags || [],
      }));
    }
  } catch {}
  
  // Fallback to old CMS content route
  const items = await fetchAPI('/content/blog');
  return (items || [])
    .map(mapBlogPost)
    .sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });
}

export async function getBlogPostBySlug(slug: string): Promise<BlogPost | null> {
  // Try new direct blog API first
  try {
    const res = await fetchAPI(`/api/blog/${slug}`);
    if (res && res.post) {
      const post = res.post;
      return {
        id: post.slug || String(post.id),
        title: post.title || '',
        excerpt: post.excerpt || '',
        date: post.published_at || post.date_created || '',
        author: post.author || 'GenofX Team',
        category: post.category || 'General',
        image: post.cover_image
          ? (post.cover_image.startsWith('http') ? post.cover_image : `https://cms-corp.genofx.com/assets/${post.cover_image}`)
          : undefined,
        content: post.content || '',
        tags: post.tags || [],
      };
    }
  } catch {}
  
  // Fallback
  const item = await fetchAPI(`/content/blog/${slug}`);
  return item ? mapBlogPost(item) : null;
}

async function getBlogPostByTitle(title: string): Promise<BlogPost | null> {
  // Inefficient without index, but works for now. Better to use slug.
  const posts = await getBlogPosts();
  return posts.find(p => p.title.toLowerCase() === title.toLowerCase()) || null;
}

// Doc Functions
function mapDocArticle(item: any): DocArticle {
  // Check if data is nested (legacy) or flat (new API)
  const data = item.data || item;
  return {
    id: (item.PK && item.PK.replace('DOC#', '')) || item.id || '',
    title: data.title || '',
    excerpt: data.description || data.excerpt || '', // description is used in migrate script
    category: data.category || 'General',
    icon: data.icon,
    customIcon: data.customIcon,
    order: data.order,
    updatedAt: data.updated_at || data.updatedAt || item.updatedAt || '',
    content: data.body_markdown || data.content || '', // migrate uses body_markdown
    seoTitle: data.seo_title || data.seoTitle,
    seoDescription: data.seo_description || data.seoDescription,
    seoKeywords: data.seoKeywords, // migrate doesn't explicit set this but might avail
    canonical: data.canonical,
    ogImage: data.ogImage,
    noindex: data.noindex
  };
}

async function getDocArticles(): Promise<DocArticle[]> {
  const items = await fetchAPI('/content/doc');
  return (items || [])
    .map(mapDocArticle)
    .sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
}

async function getCategoryOrder(): Promise<{ [categoryId: string]: number }> {
  try {
    const config = await fetchAPI('/content/doc/category-order');
    if (config?.data?.categories) {
      const order: { [key: string]: number } = {};
      config.data.categories.forEach((cat: any, idx: number) => {
        order[cat.id] = cat.order ?? idx;
      });
      return order;
    }
  } catch (e) {
    console.error('Failed to fetch category order:', e);
  }
  return {};
}

async function getDocCategories(): Promise<DocCategory[]> {
  const [articles, categoryOrder] = await Promise.all([getDocArticles(), getCategoryOrder()]);
  const map = new Map<string, DocCategory>();
  for (const a of articles) {
    if (!a.category) continue;
    if (!map.has(a.category)) {
      map.set(a.category, { 
        id: a.category, 
        name: a.category, 
        icon: a.icon || 'FileText', 
        customIcon: a.customIcon,
        order: categoryOrder[a.category] ?? Infinity
      });
    }
  }
  const categories = Array.from(map.values());
  // Sort by order field
  categories.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  return categories;
}

async function getDocArticleBySlug(slug: string): Promise<DocArticle | null> {
  const item = await fetchAPI(`/content/doc/${slug}`);
  return item ? mapDocArticle(item) : null;
}

async function getDocArticleByTitle(title: string): Promise<DocArticle | null> {
  const articles = await getDocArticles();
  return articles.find(a => a.title.toLowerCase() === title.toLowerCase()) || null;
}

// GenOfX Apps Functions (Internal Tools)
function mapGenOfXApp(item: any): GenOfXApp {
  // Support both old format (item.data) and new format (flat)
  const data = item.data || item;
  const normalizedIcon = normalizeIconFields(data, {
    defaultType: 'url',
    allowLucideFallback: false,
    context: 'mapGenOfXApp',
  });
  const appMode = String(data.mode || data.app_mode || data.status || '').toLowerCase() || undefined;
  const maintenanceMode =
    data.maintenance_mode === true ||
    data.maintenanceMode === true ||
    data.is_maintenance === true ||
    data.isMaintenance === true ||
    data.coming_soon === true ||
    data.comingSoon === true ||
    data.enabled === false ||
    appMode === 'maintenance' ||
    appMode === 'coming_soon' ||
    appMode === 'coming-soon';

  return {
    app_id: (item.PK && item.PK.replace('APP#', '')) || item.app_id || item.id || '',
    id: item.id || (item.PK && item.PK.replace('APP#', '')),
    name: data.name || data.app_name || '',
    category: data.category || 'Tools',
    description: data.description || '',
    icon_url: normalizedIcon.icon_url || undefined,
    icon_svg: normalizedIcon.icon_svg || undefined,
    icon_type: normalizedIcon.icon_type === 'lucide' ? 'url' : normalizedIcon.icon_type,
    order: data.order,
    enabled: data.enabled !== false,
    maintenance_mode: maintenanceMode,
    app_mode: appMode,
    type: data.type || 'internal',
    is_manual: data.is_manual !== undefined ? data.is_manual : false, // Default to system app
    // New fields
    screenshots: data.screenshots,
    descriptionMdx: data.description_mdx || data.descriptionMdx,
    icon: data.icon_object || data.icon,
    features: data.features,
    useCases: data.use_cases || data.useCases,
    developer: data.developer,
    version: data.version,
    docsUrl: data.docs_url || data.docsUrl,
    supportEmail: data.support_email || data.supportEmail,
    isPublished: data.is_published !== false,
    isFeatured: data.is_featured,
    minPlan: data.min_plan,
    rating: data.rating,
    installCount: data.install_count || data.install_count || data.installCount,
  };
}

async function getGenOfXApps(limit?: number, offset?: number, sortBy?: 'popularity' | 'order'): Promise<GenOfXApp[]> {
  try {
    // Build API URL with parameters
    const params = new URLSearchParams();
    if (limit) params.append('limit', limit.toString());
    if (offset) params.append('offset', offset.toString());
    
    // Try new GenofX API endpoint first
    const queryString = params.toString() ? `?${params.toString()}` : '';
    const response = await fetchAPI(`/api/genofx-apps${queryString}`);
    
    // Handle both array response and object with apps property
    const items = Array.isArray(response) ? response : (response?.apps || []);
    
    if (items && items.length > 0) {
      let sorted = items
        .map(mapGenOfXApp)
        .filter(app => app.enabled !== false);
      
      // Sort by popularity (install count, rating) or default order
      if (sortBy === 'popularity') {
        sorted = sorted.sort((a, b) => {
          const aScore = (a.installCount || 0) * 0.7 + (a.rating || 0) * 30;
          const bScore = (b.installCount || 0) * 0.7 + (b.rating || 0) * 30;
          return bScore - aScore;
        });
      } else {
        sorted = sorted.sort((a, b) => (a.order || 0) - (b.order || 0));
      }
      return sorted;
    }
  } catch (error) {
    console.warn('Failed to fetch from /api/genofx-apps:', error);
  }
  
  // Return empty array if API fails (no fallback to CMS)
  console.warn('[getGenOfXApps] No apps available from backend API');
  return [];
}

async function getGenOfXApp(id: string): Promise<GenOfXApp | null> {
  try {
    // Try new endpoint first
    const item = await fetchAPI(`/api/genofx-apps/${id}`);
    if (item) return mapGenOfXApp(item);
  } catch (error) {
    console.warn(`Failed to fetch from /api/genofx-apps/${id}, falling back to /apps:`, error);
  }
  
  // Fallback to old endpoint
  const item = await fetchAPI(`/content/app/${id}`);
  return item ? mapGenOfXApp(item) : null;
}

// Connectors Functions
type Connector = {
  id: string;
  name: string;
  app_name?: string;
  app_id?: string;
  category: string;
  description: string;
  icon?: string;
  icon_url?: string;
  icon_svg?: string;
  icon_type?: "url" | "svg_code" | "lucide";
  order?: number;
  enabled?: boolean;
  auth_type?: "oauth2" | "api_key" | "custom" | "none";
  client_id?: string;
  client_secret?: string;
};

function mapConnector(item: any): Connector {
  const data = item.data || item;
  
  // Handle OAuth provider format (id, name, category, scopes)
  // Also handle connector registry format (icon, icon_url, icon_svg, icon_type)
  const normalizedIcon = normalizeIconFields(data, {
    defaultType: 'lucide',
    allowLucideFallback: true,
    context: 'mapConnector',
  });
  
  return {
    id: data.id || data.provider_id || '',
    name: data.name || data.connector_name || '',
    app_name: data.app_name || data.name || '',
    app_id: data.app_id || data.id || '',
    category: data.category || 'Other',
    description: data.description || '',
    icon: data.icon || '',
    icon_url: normalizedIcon.icon_url || '',
    icon_svg: normalizedIcon.icon_svg || '',
    icon_type: normalizedIcon.icon_type,
    order: data.order,
    enabled: data.enabled !== false,
    auth_type: data.auth_type || data.authType || 'oauth',
    client_id: data.client_id || '',
    client_secret: data.client_secret || ''
  };
}

async function getConnectors(): Promise<Connector[]> {
  try {
    // Fetch from backend OAuth providers endpoint
    const response = await fetchAPI('/api/oauth/providers');
    
    // Handle both array response and object with providers property
    const items = Array.isArray(response) ? response : (response?.providers || []);
    
    if (items && items.length > 0) {
      return items
        .map(mapConnector)
        .filter(connector => connector.enabled !== false)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
    }
  } catch (error) {
    console.warn('[getConnectors] Failed to fetch from /api/oauth/providers:', error);
  }
  
  // Return empty array if API fails (no fallback to CMS)
  console.warn('[getConnectors] No connectors available from backend API');
  return [];
}

async function getConnector(id: string): Promise<Connector | null> {
  const item = await fetchAPI(`/content/connector/${id}`);
  return item ? mapConnector(item) : null;
}

// Site Content (Homepage) — no longer fetched from CMS
export async function getSiteContent(): Promise<any | null> {
  return null;
}

// Pricing — hardcoded v7 plans (no longer fetched from CMS)
export async function getPricing(): Promise<PricingData | null> {
  const base: PricingData = {
    hero: { title: 'Simple Pricing', subtitle: 'Choose your plan', description: 'Run any software in the cloud. Free forever with ads, or $12/month Enterprise.' },
    meta: { title: 'Pricing', description: 'GenofX pricing plans' },
    mode: 'active',
    plans: [],
    comparisonTable: [],
  };

  // v7 Pricing: 2 plans — Free + Enterprise
  // Free = unlimited compute (ad-funded), 2GB storage, 8 min idle, ads
  // Enterprise = $12/mo, 50hrs, 20GB, no ads, overage: $0.15/hr + $0.10/GB
  const freePlan = {
    id: 'free',
    name: 'Free',
    icon: undefined,
    price: '$0',
    period: '/month',
    description: 'Get started with GenofX Cloud OS at no cost.',
    features: [
      '1 concurrent session',
      'Unlimited apps access',
      '2 GB storage',
      'No time limit (8 min idle timeout)',
      'Ad-supported',
    ],
    popular: false,
    comingSoon: base.mode !== 'active',
    comingSoonLabel: 'Coming Soon',
    cta: { label: 'Get Started', href: 'https://dash.genofx.com/auth/signup' },
  };

  const enterprisePlan = {
    id: 'enterprise',
    name: 'Enterprise',
    icon: undefined,
    price: '$12',
    period: '/month',
    description: '50 hours included, more storage, no ads.',
    features: [
      '1 concurrent session',
      'Unlimited apps access',
      '20 GB storage (overage: $0.15/GB)',
      '50 hrs/month included (overage: $0.15/hr)',
      'No time limit (8 min idle timeout)',
      'Ad-free experience',
    ],
    popular: true,
    comingSoon: base.mode !== 'active',
    comingSoonLabel: 'Coming Soon',
    cta: { label: 'Get Started', href: 'https://dash.genofx.com/auth/signup' },
  };

  base.plans = [freePlan, enterprisePlan];

  return base;
}


// Events
async function getEvents(): Promise<EventItem[]> {
  const items = await fetchAPI('/content/event');
  return (items || []).map((item: any) => ({
    id: item.PK.replace('EVENT#', ''),
    title: item.data.title || '',
    date: item.data.date || '',
    location: item.data.location,
    type: item.data.type,
    content: ''
  })).sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

// Integrations
async function getIntegrations(): Promise<IntegrationApp[]> {
  // Use new filtered endpoint
  const items = await fetchAPI('/content/app');
  return (items || []).map((item: any) => {
    const normalizedIcon = normalizeIconFields(item, {
      defaultType: 'url',
      allowLucideFallback: false,
      context: 'getIntegrations',
    });
    const appMode = String(item.mode || item.app_mode || item.status || '').toLowerCase() || undefined;
    const maintenanceMode =
      item.maintenance_mode === true ||
      item.maintenanceMode === true ||
      item.is_maintenance === true ||
      item.isMaintenance === true ||
      item.coming_soon === true ||
      item.comingSoon === true ||
      item.enabled === false ||
      appMode === 'maintenance' ||
      appMode === 'coming_soon' ||
      appMode === 'coming-soon';

    return {
      id: item.PK?.replace('APP#', '') || item.id,
      name: item.app_name || item.name || '',
      icon_type: normalizedIcon.icon_type === 'lucide' ? 'url' : normalizedIcon.icon_type,
      icon_svg: normalizedIcon.icon_svg,
      icon_url: normalizedIcon.icon_url,
      description: item.description || '',
      category: item.category || '',
      maintenance_mode: maintenanceMode,
      app_mode: appMode,
      authType: item.authType,
      connected: !!item.client_id || !!item.apiKey,
      rating: item.rating || 0,
      installs: item.install_count || item.totalInstalls || 0
    };
  });
}

// Static/Legal Pages
export async function getStaticPage(slug: string): Promise<any | null> {
  // Try static legal pages first — but only if the manifest actually carries content.
  // (The manifest entries have empty content + a dead mdxPath, so without this guard
  // the legal pages would render blank. Falling through lets each page's own fallback
  // constant — the maintained source of truth — render instead.)
  try {
    const { getLegalPageBySlug } = await import('./legalPagesLoader');
    const legalPage = await getLegalPageBySlug(slug);
    if (legalPage && legalPage.content && legalPage.content.trim().length > 0) {
      return {
        hero: { 
          title: legalPage.title, 
          subtitle: "Legal Information", 
          description: legalPage.seoDescription 
        },
        content: legalPage.content,
        seo: {
          title: legalPage.seoTitle,
          description: legalPage.seoDescription,
          keywords: legalPage.seoKeywords,
          canonical: `https://genofx.com/${legalPage.slug}`,
          ogImage: undefined,
          noindex: legalPage.noindex
        }
      };
    }
  } catch (error) {
    console.error('Error loading static legal page:', error);
  }

  // Try general page from API
  try {
    const item = await fetchAPI(`/content/page/${slug}`);
    if (item) return item.data;
  } catch (error) {
    console.error('Error loading page from API:', error);
  }

  return null;
}

export async function getPageData(slug: string) {
  return getStaticPage(slug);
}

// SEO
export async function getPageSEO(slug: string): Promise<PageSEO | null> {
  // 1. Try generic SEO registry (migrated as SEO#pages)
  const registryItem = await fetchAPI('/content/seo/pages');
  if (registryItem?.data?.[slug]) {
    return registryItem.data[slug];
  }

  // 2. Try fetching specific content item SEO
  if (slug === 'index') {
    const site = await getSiteContent();
    return site?.seo || null;
  }

  // Try generic page
  const page = await fetchAPI(`/content/page/${slug}`);
  if (page?.data?.seo) return page.data.seo;
  if (page?.data) {
    // Fallback to title/desc
    return {
      title: page.data.title,
      description: page.data.description,
    };
  }

  return null;
}

// Auth & User Functions
// Lumina is a public marketing site - no authentication needed
async function fetchAuthenticatedAPI(endpoint: string, method: string = 'GET', body?: any) {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const res = await fetch(`${getApiBaseUrl()}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });

    if (!res.ok) {
      if (res.status === 404) return null;
      throw new Error(`API Error ${res.status}: ${res.statusText}`);
    }

    // For 204 No Content
    if (res.status === 204) return null;

    return res.json();
  } catch (err) {
    console.error("Auth API Error:", err);
    throw err;
  }
}

async function getUserApps(): Promise<string[]> {
  const data = await fetchAuthenticatedAPI('/user/apps');
  return data?.apps || [];
}

async function installApp(slug: string): Promise<boolean> {
  await fetchAuthenticatedAPI(`/apps/${slug}/install`, 'POST');
  return true;
}

async function uninstallApp(slug: string): Promise<boolean> {
  await fetchAuthenticatedAPI(`/apps/${slug}`, 'DELETE');
  return true;
}

type UserDashboard = {
  id: string;
  name: string;
  url: string;
  role: string;
};

async function getUserDashboards(): Promise<UserDashboard[]> {
  const data = await fetchAuthenticatedAPI('/user/dashboards');
  return data || [];
}

// Changelog and Status (Not migrated yet, keep mock or migrate soon)
export type ChangelogEntry = {
  id: string;
  version: string;
  date: string;
  title: string;
  content: string;
  type: 'major' | 'minor' | 'patch';
};

type StatusIncident = any;

export async function getChangelogEntries(): Promise<ChangelogEntry[]> { 
  // Try new direct changelog API first
  try {
    const res = await fetchAPI('/api/changelog');
    if (res && res.entries && Array.isArray(res.entries) && res.entries.length > 0) {
      return res.entries.map((entry: any) => ({
        id: entry.slug || String(entry.id),
        version: entry.version || '',
        date: entry.published_at || entry.created_at || '',
        title: entry.title || '',
        content: entry.content || '',
        type: entry.type || 'minor',
      }));
    }
  } catch {}

  // Fallback to old CMS content route
  try {
    const res = await fetchAPI('/content/changelog');
    if (!res) return [];

    if (Array.isArray(res)) {
      return res.map((item: any, idx: number) => {
        const data = item.data || item;
        return {
          id: (item.PK && String(item.PK).replace('CHANGELOG#', '')) || item.id || data.id || `changelog-${idx}`,
          version: data.version || data.version_name || data.title || '',
          date: data.date || data.published_at || data.createdAt || '',
          title: data.title || (data.version ? `Release ${data.version}` : 'Release'),
          content: data.content || data.body_markdown || data.body || '',
          type: data.type || 'minor'
        } as ChangelogEntry;
      });
    }

    if (res.data && Array.isArray(res.data.releases)) {
      return res.data.releases.map((data: any, idx: number) => ({
        id: data.id || `release-${idx}`,
        version: data.version || '',
        date: data.date || data.published_at || '',
        title: data.title || `Release ${data.version || ''}`,
        content: data.content || data.body_markdown || '',
        type: data.type || 'minor'
      } as ChangelogEntry));
    }
  } catch (e) {
    console.error('Failed to fetch changelog entries:', e);
  }

  return [];
}
async function getChangelogEntryByTitle(_t: string): Promise<ChangelogEntry | null> { 
  const entries = await getChangelogEntries();
  return entries.find(e => e.title === _t) || null;
}
async function getStatusIncidents(): Promise<StatusIncident[]> { return []; }
