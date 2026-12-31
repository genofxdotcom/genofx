const db = require('../config/db');

const TABLE_NAME = 'cms_content';

function normalizeDocRow(row) {
  const item = {
    PK: row.pk,
    SK: row.sk,
    GSI1PK: row.gsi1pk,
    GSI1SK: row.gsi1sk,
    data: row.data || {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };

  return {
    PK: item.PK,
    SK: item.SK,
    id: (item.PK || '').replace('DOC#', ''),
    title: item.data?.title || '',
    description: item.data?.description || '',
    category: item.data?.category || '',
    body_markdown: item.data?.body_markdown || '',
    body_html: item.data?.body_html || '',
    content: item.data?.content || item.data?.body_markdown || '',
    seo_title: item.data?.seoTitle || item.data?.seo_title || '',
    seo_description: item.data?.seoDescription || item.data?.seo_description || '',
    slug: item.data?.slug || '',
    updated_at: item.data?.updated_at || item.data?.updatedAt || item.updatedAt || '',
    created_at: item.data?.created_at || item.createdAt || '',
    excerpt: item.data?.excerpt || item.data?.description || '',
    ...item,
  };
}

function normalizeAppRow(row) {
  const iconType = row.icon_type === 'svg' ? 'svg_code' : (row.icon_type || (row.icon_svg ? 'svg_code' : 'url'));
  return {
    id: row.id,
    name: row.name || '',
    app_name: row.name || '',
    icon: (iconType === 'svg_code' && row.icon_svg) ? row.icon_svg : (row.icon_url || ''),
    icon_url: row.icon_url || '',
    icon_svg: row.icon_svg || '',
    icon_type: iconType,
    description: row.description || '',
    category: row.category || '',
    authType: row.settings?.auth_type || row.settings?.authType || 'oauth2',
    connected: false,
    rating: row.rating || 0,
    installs: row.install_count || 0,
    enabled: row.is_published !== false,
  };
}

/**
 * Get a single document by slug
 * @param {string} slug - Document slug (e.g., 'getting-started')
 * @returns {Promise<Object|null>} Document object or null if not found
 */
async function getDoc(slug) {
  try {
    if (!slug) throw new Error('Slug is required');

    const result = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE pk = $1 AND sk = 'CONTENT'
       LIMIT 1`,
      [`DOC#${slug}`]
    );

    if (result.rows.length > 0) {
      return normalizeDocRow(result.rows[0]);
    }

    return null;
  } catch (error) {
    console.error(`Error fetching doc ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Get documents by category using GSI
 * @param {string} category - Category name (e.g., 'communication')
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of documents in category
 */
async function getDocsByCategory(category, options = {}) {
  try {
    if (!category) throw new Error('Category is required');

    const { limit = 100, sortAscending = false } = options;

    const result = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE gsi1pk = 'DOC'
         AND COALESCE(data->>'category', '') = $1
       ORDER BY "updatedAt" ${sortAscending ? 'ASC' : 'DESC'}
       LIMIT $2`,
      [category, Number(limit)]
    );

    return result.rows.map(normalizeDocRow);
  } catch (error) {
    console.error(`Error fetching docs by category ${category}:`, error.message);
    throw error;
  }
}

/**
 * Get documents by tag using GSI
 * @param {string} tag - Tag name (e.g., 'email')
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of documents with tag
 */
async function getDocsByTag(tag, options = {}) {
  try {
    if (!tag) throw new Error('Tag is required');

    const { limit = 100, sortAscending = false } = options;

    const result = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE gsi1pk = 'DOC'
         AND (
           EXISTS (
             SELECT 1
             FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(data->'tags') = 'array' THEN data->'tags' ELSE '[]'::jsonb END
             ) AS t(tag_value)
             WHERE lower(t.tag_value) = lower($1)
           )
         )
       ORDER BY "updatedAt" ${sortAscending ? 'ASC' : 'DESC'}
       LIMIT $2`,
      [tag, Number(limit)]
    );

    return result.rows.map(normalizeDocRow);
  } catch (error) {
    console.error(`Error fetching docs by tag ${tag}:`, error.message);
    throw error;
  }
}

/**
 * Get all published documents
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of all published docs
 */
async function getAllDocs(options = {}) {
  try {
    const { limit = 1000 } = options;

    const result = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE gsi1pk = 'DOC'
       ORDER BY "updatedAt" DESC
       LIMIT $1`,
      [Number(limit)]
    );

    return result.rows.map(normalizeDocRow);
  } catch (error) {
    console.error('Error fetching all docs:', error.message);
    throw error;
  }
}

/**
 * Get app metadata by slug
 * @param {string} slug - App slug (e.g., 'slack')
 * @returns {Promise<Object|null>} App metadata or null
 */
async function getApp(slug) {
  try {
    if (!slug) throw new Error('Slug is required');

    const result = await db.query(
      `SELECT id, name, description, category, icon_type, icon_svg, icon_url,
              settings, rating, install_count, is_published
       FROM genofx_apps
       WHERE id = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [slug]
    );

    if (result.rows.length > 0) {
      return normalizeAppRow(result.rows[0]);
    }

    return null;
  } catch (error) {
    console.error(`Error fetching app ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Get apps by category (for appstore)
 * @param {string} category - Category name
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Apps in category
 */
async function getAppsByCategory(category, options = {}) {
  try {
    if (!category) throw new Error('Category is required');

    const { limit = 100 } = options;

    const result = await db.query(
      `SELECT id, name, description, category, icon_type, icon_svg, icon_url,
              settings, rating, install_count, is_published
       FROM genofx_apps
       WHERE deleted_at IS NULL
         AND COALESCE(category, '') = $1
       ORDER BY updated_at DESC
       LIMIT $2`,
      [category, Number(limit)]
    );

    return result.rows.map(normalizeAppRow);
  } catch (error) {
    console.error(`Error fetching apps by category ${category}:`, error.message);
    throw error;
  }
}

/**
 * Get all apps
 * @param {Object} options - Query options
 * @returns {Promise<Array>} All apps
 */
async function getAllApps(options = {}) {
  try {
    const { limit = 100 } = options;
    const result = await db.query(
      `SELECT id, name, description, category, icon_type, icon_svg, icon_url,
              settings, rating, install_count, is_published
       FROM genofx_apps
       WHERE deleted_at IS NULL
       ORDER BY updated_at DESC
       LIMIT $1`,
      [Number(limit)]
    );
    return result.rows.map(normalizeAppRow);
  } catch (error) {
    console.error('Error fetching all apps:', error.message);
    throw error;
  }
}

/**
 * Get popular apps (sorted by install count)
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Apps sorted by popularity
 */
async function getPopularApps(options = {}) {
  try {
    const { limit = 50 } = options;

    const result = await db.query(
      `SELECT id, name, description, category, icon_type, icon_svg, icon_url,
              settings, rating, install_count, is_published
       FROM genofx_apps
       WHERE deleted_at IS NULL
       ORDER BY COALESCE(install_count, 0) DESC, COALESCE(rating, 0) DESC
       LIMIT $1`,
      [Number(limit)]
    );

    return result.rows.map(normalizeAppRow);
  } catch (error) {
    console.error('Error fetching popular apps:', error.message);
    throw error;
  }
}

/**
 * Search docs/apps by text (simple substring search)
 * @param {string} query - Search query
 * @param {Object} options - Options
 * @returns {Promise<Array>} Matching items
 */
async function search(query, options = {}) {
  try {
    if (!query || query.trim().length === 0) throw new Error('Search query is required');

    const { limit = 100, includeApps = true } = options;

    const docsResult = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE gsi1pk = 'DOC'
         AND (
           COALESCE(data->>'title', '') ILIKE $1
           OR COALESCE(data->>'description', '') ILIKE $1
           OR COALESCE(data->>'content', '') ILIKE $1
         )
       ORDER BY "updatedAt" DESC
       LIMIT $2`,
      [`%${query}%`, Number(limit)]
    );

    const docs = docsResult.rows.map((row) => ({
      content_type: 'document',
      ...normalizeDocRow(row),
    }));

    if (!includeApps) {
      return docs;
    }

    const appsLimit = Math.max(1, Number(limit) - docs.length);
    const appsResult = await db.query(
      `SELECT id, name, description, category, icon_type, icon_svg, icon_url,
              settings, rating, install_count, is_published
       FROM genofx_apps
       WHERE deleted_at IS NULL
         AND (
           COALESCE(name, '') ILIKE $1
           OR COALESCE(description, '') ILIKE $1
         )
       ORDER BY updated_at DESC
       LIMIT $2`,
      [`%${query}%`, appsLimit]
    );

    const apps = appsResult.rows.map((row) => ({
      content_type: 'app',
      ...normalizeAppRow(row),
    }));

    return [...docs, ...apps];
  } catch (error) {
    console.error(`Error searching for '${query}':`, error.message);
    throw error;
  }
}

/**
 * Create/update a document (admin operation)
 * @param {string} slug - Document slug
 * @param {Object} data - Document data
 * @returns {Promise<Object>} Updated document
 */
async function upsertDoc(slug, data) {
  try {
    if (!slug) throw new Error('Slug is required');
    if (!data.title) throw new Error('Title is required');
    
    const now = new Date().toISOString();
    
    const payload = {
      title: data.title,
      description: data.description || '',
      body_markdown: data.body_markdown || '',
      body_html: data.body_html || '',
      content: data.content || data.body_markdown || '',
      tags: data.tags || [],
      status: data.status || 'draft',
      published_at: data.published_at || now,
      created_at: data.created_at || now,
      updated_at: now,
      seo_title: data.seo_title || data.title,
      seo_description: data.seo_description || data.description,
      category: data.category || '',
      slug,
      excerpt: data.excerpt || data.description || '',
    };

    await db.query(
      `INSERT INTO cms_content (pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt")
       VALUES ($1, 'CONTENT', 'DOC', $2, $3::jsonb, $4::timestamptz, $5::timestamptz)
       ON CONFLICT (pk, sk) DO UPDATE SET
         gsi1pk = EXCLUDED.gsi1pk,
         gsi1sk = EXCLUDED.gsi1sk,
         data = EXCLUDED.data,
         "updatedAt" = EXCLUDED."updatedAt"`,
      [`DOC#${slug}`, slug, JSON.stringify(payload), payload.created_at, now]
    );

    const row = await db.query(
      `SELECT pk, sk, gsi1pk, gsi1sk, data, "createdAt", "updatedAt"
       FROM cms_content
       WHERE pk = $1 AND sk = 'CONTENT'`,
      [`DOC#${slug}`]
    );

    return row.rows.length ? normalizeDocRow(row.rows[0]) : null;
  } catch (error) {
    console.error(`Error upserting doc ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Delete a document (admin operation)
 * @param {string} slug - Document slug
 * @returns {Promise<void>}
 */
async function deleteDoc(slug) {
  try {
    if (!slug) throw new Error('Slug is required');

    await db.query(
      `DELETE FROM cms_content
       WHERE pk = $1 AND sk = 'CONTENT'`,
      [`DOC#${slug}`]
    );
  } catch (error) {
    console.error(`Error deleting doc ${slug}:`, error.message);
    throw error;
  }
}

module.exports = {
  // Docs operations
  getDoc,
  getDocsByCategory,
  getDocsByTag,
  getAllDocs,
  upsertDoc,
  deleteDoc,
  
  // Apps operations
  getApp,
  getAllApps,
  getAppsByCategory,
  getPopularApps,
  
  // Search
  search,
  
  // Table info
  TABLE_NAME,
  CONTENT_TYPES: {
    DOCUMENT: 'document',
    APP: 'app'
  }
};
