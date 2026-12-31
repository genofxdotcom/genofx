/**
 * Documentation Service
 * Manages GenofX documentation system
 */

const db = require('../config/db');

/**
 * Get all documentation
 */
async function getAllDocs(options = {}) {
  try {
    const { limit = 100, offset = 0, published = true } = options;
    
    let query = 'SELECT * FROM cms_docs';
    const params = [];
    
    if (published) {
      query += ' WHERE is_published = true';
    }
    
    query += ' ORDER BY category, order_index, created_at DESC LIMIT $1 OFFSET $2';
    params.push(limit, offset);
    
    const result = await db.query(query, params);
    return result.rows;
  } catch (error) {
    console.error('Error fetching all docs:', error.message);
    throw error;
  }
}

/**
 * Get documentation by slug
 */
async function getDocBySlug(slug) {
  try {
    const result = await db.query(
      'SELECT * FROM cms_docs WHERE slug = $1 AND is_published = true',
      [slug]
    );
    return result.rows[0] || null;
  } catch (error) {
    console.error(`Error fetching doc ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Get documentation by category
 */
async function getDocsByCategory(category, options = {}) {
  try {
    const { limit = 100, offset = 0 } = options;
    
    const result = await db.query(
      `SELECT * FROM cms_docs 
       WHERE category = $1 AND is_published = true 
       ORDER BY order_index, created_at DESC 
       LIMIT $2 OFFSET $3`,
      [category, limit, offset]
    );
    return result.rows;
  } catch (error) {
    console.error(`Error fetching docs for category ${category}:`, error.message);
    throw error;
  }
}

/**
 * Get documentation categories
 */
async function getCategories() {
  try {
    const result = await db.query(
      `SELECT DISTINCT category FROM cms_docs 
       WHERE is_published = true 
       ORDER BY category`
    );
    return result.rows.map(r => r.category);
  } catch (error) {
    console.error('Error fetching categories:', error.message);
    throw error;
  }
}

/**
 * Create documentation
 */
async function createDoc(data) {
  try {
    const { title, slug, content, category, order_index = 0 } = data;
    
    if (!title || !slug || !content || !category) {
      throw new Error('Missing required fields: title, slug, content, category');
    }
    
    const result = await db.query(
      `INSERT INTO cms_docs (title, slug, content, category, order_index, is_published)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING *`,
      [title, slug, content, category, order_index]
    );
    
    return result.rows[0];
  } catch (error) {
    console.error('Error creating doc:', error.message);
    throw error;
  }
}

/**
 * Update documentation
 */
async function updateDoc(slug, data) {
  try {
    const { title, content, category, order_index, is_published } = data;
    
    const updates = [];
    const params = [];
    let paramIndex = 1;
    
    if (title !== undefined) {
      updates.push(`title = $${paramIndex++}`);
      params.push(title);
    }
    if (content !== undefined) {
      updates.push(`content = $${paramIndex++}`);
      params.push(content);
    }
    if (category !== undefined) {
      updates.push(`category = $${paramIndex++}`);
      params.push(category);
    }
    if (order_index !== undefined) {
      updates.push(`order_index = $${paramIndex++}`);
      params.push(order_index);
    }
    if (is_published !== undefined) {
      updates.push(`is_published = $${paramIndex++}`);
      params.push(is_published);
    }
    
    if (updates.length === 0) {
      throw new Error('No fields to update');
    }
    
    params.push(slug);
    
    const result = await db.query(
      `UPDATE cms_docs SET ${updates.join(', ')} WHERE slug = $${paramIndex} RETURNING *`,
      params
    );
    
    return result.rows[0] || null;
  } catch (error) {
    console.error(`Error updating doc ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Delete documentation
 */
async function deleteDoc(slug) {
  try {
    const result = await db.query(
      'DELETE FROM cms_docs WHERE slug = $1 RETURNING *',
      [slug]
    );
    return result.rows[0] || null;
  } catch (error) {
    console.error(`Error deleting doc ${slug}:`, error.message);
    throw error;
  }
}

/**
 * Remove old documentation (40+ old docs)
 */
async function removeOldDocs() {
  try {
    // Get count of docs before deletion
    const countBefore = await db.query('SELECT COUNT(*) as count FROM cms_docs');
    const beforeCount = countBefore.rows[0].count;
    
    // Delete all docs (clean slate for new documentation system)
    const result = await db.query('DELETE FROM cms_docs RETURNING id');
    const deletedCount = result.rows.length;
    
    console.log(`Removed ${deletedCount} old documentation entries`);
    
    return {
      success: true,
      before: beforeCount,
      deleted: deletedCount,
      after: 0
    };
  } catch (error) {
    console.error('Error removing old docs:', error.message);
    throw error;
  }
}

/**
 * Verify documentation table
 */
async function verifyDocsTable() {
  try {
    const result = await db.query(
      `SELECT COUNT(*) as count FROM cms_docs`
    );
    return {
      success: true,
      count: result.rows[0].count,
      message: 'Documentation table verified'
    };
  } catch (error) {
    console.error('Error verifying docs table:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Search documentation
 */
async function searchDocs(query, options = {}) {
  try {
    const { limit = 100, offset = 0 } = options;
    
    const searchQuery = `%${query}%`;
    
    const result = await db.query(
      `SELECT * FROM cms_docs 
       WHERE is_published = true AND (
         title ILIKE $1 OR 
         content ILIKE $1 OR 
         category ILIKE $1
       )
       ORDER BY 
         CASE WHEN title ILIKE $1 THEN 1 ELSE 2 END,
         created_at DESC
       LIMIT $2 OFFSET $3`,
      [searchQuery, limit, offset]
    );
    
    return result.rows;
  } catch (error) {
    console.error('Error searching docs:', error.message);
    throw error;
  }
}

module.exports = {
  getAllDocs,
  getDocBySlug,
  getDocsByCategory,
  getCategories,
  createDoc,
  updateDoc,
  deleteDoc,
  removeOldDocs,
  verifyDocsTable,
  searchDocs
};
