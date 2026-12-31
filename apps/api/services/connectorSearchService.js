/**
 * Connector Search Service
 * Implements full-text search and filtering for 600+ connectors
 * 
 * Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6
 */

const { query } = require('../config/db');

class ConnectorSearchService {
  constructor() {
    this.defaultLimit = 20;
    this.maxLimit = 100;
    this.cacheTTL = 3600000; // 1 hour in milliseconds
  }

  /**
   * Search connectors with full-text search and filtering
   * @param {string} searchQuery - Search term (name, description, category)
   * @param {Object} filters - Filter options
   * @param {string[]} filters.categories - Filter by categories
   * @param {string[]} filters.types - Filter by types (source, destination, transform)
   * @param {string[]} filters.authMethods - Filter by auth methods
   * @param {string[]} filters.statuses - Filter by status (configured, not_configured, error)
   * @param {Object} pagination - Pagination options
   * @param {number} pagination.limit - Number of results per page (default: 20, max: 100)
   * @param {number} pagination.offset - Number of results to skip (default: 0)
   * @param {string} pagination.sortBy - Sort field (name, category, type, relevance)
   * @param {string} pagination.sortOrder - Sort order (asc, desc)
   * @returns {Promise<Object>} Search results with total count
   */
  async searchConnectors(searchQuery = '', filters = {}, pagination = {}) {
    try {
      const limit = Math.min(pagination.limit || this.defaultLimit, this.maxLimit);
      const offset = pagination.offset || 0;
      const sortBy = pagination.sortBy || 'name';
      const sortOrder = (pagination.sortOrder || 'asc').toUpperCase();

      // Build the search query
      const { sql, params } = this.buildSearchQuery(searchQuery, filters, limit, offset, sortBy, sortOrder);

      // Execute search query
      const result = await query(sql, params);

      // Get total count
      const countSql = this.buildCountQuery(searchQuery, filters);
      const countResult = await query(countSql.sql, countSql.params);
      const total = parseInt(countResult.rows[0].total, 10);

      return {
        connectors: result.rows,
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      };
    } catch (error) {
      console.error('Error searching connectors:', error.message);
      throw new Error(`Failed to search connectors: ${error.message}`);
    }
  }

  /**
   * Build optimized SQL query for search and filtering
   * @private
   */
  buildSearchQuery(searchQuery, filters, limit, offset, sortBy, sortOrder) {
    const params = [];
    let whereConditions = ['is_active = true'];
    let paramIndex = 1;

    // Full-text search on name, description, category
    if (searchQuery && searchQuery.trim()) {
      const searchTerm = `%${searchQuery.trim()}%`;
      whereConditions.push(
        `(name ILIKE $${paramIndex} OR description ILIKE $${paramIndex} OR category ILIKE $${paramIndex})`
      );
      params.push(searchTerm);
      paramIndex++;
    }

    // Category filter
    if (filters.categories && filters.categories.length > 0) {
      const placeholders = filters.categories.map(() => `$${paramIndex++}`).join(',');
      whereConditions.push(`category IN (${placeholders})`);
      params.push(...filters.categories);
    }

    // Type filter (source, destination, transform)
    if (filters.types && filters.types.length > 0) {
      const placeholders = filters.types.map(() => `$${paramIndex++}`).join(',');
      whereConditions.push(`type IN (${placeholders})`);
      params.push(...filters.types);
    }

    // Auth method filter
    if (filters.authMethods && filters.authMethods.length > 0) {
      const authConditions = filters.authMethods.map(() => {
        const placeholder = `$${paramIndex++}`;
        return `auth_methods::text ILIKE '%' || ${placeholder} || '%'`;
      }).join(' OR ');
      whereConditions.push(`(${authConditions})`);
      params.push(...filters.authMethods);
    }

    // Build sort clause
    let sortClause = 'ORDER BY name ASC';
    if (sortBy === 'category') {
      sortClause = `ORDER BY category ${sortOrder}, name ASC`;
    } else if (sortBy === 'type') {
      sortClause = `ORDER BY type ${sortOrder}, name ASC`;
    } else if (sortBy === 'relevance' && searchQuery) {
      // Relevance sorting: prioritize name matches over description matches
      sortClause = `ORDER BY 
        CASE 
          WHEN name ILIKE $${paramIndex} THEN 1
          WHEN description ILIKE $${paramIndex} THEN 2
          ELSE 3
        END ASC,
        name ASC`;
      params.push(`%${searchQuery.trim()}%`, `%${searchQuery.trim()}%`);
      paramIndex += 2;
    } else {
      sortClause = `ORDER BY name ${sortOrder}`;
    }

    const sql = `
      SELECT 
        id,
        name,
        description,
        icon_url,
        category,
        type,
        auth_methods,
        required_fields,
        documentation_url,
        version,
        created_at,
        updated_at
      FROM connector_metadata
      WHERE ${whereConditions.join(' AND ')}
      ${sortClause}
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;

    params.push(limit, offset);

    return { sql, params };
  }

  /**
   * Build count query for total results
   * @private
   */
  buildCountQuery(searchQuery, filters) {
    const params = [];
    let whereConditions = ['is_active = true'];
    let paramIndex = 1;

    // Full-text search on name, description, category
    if (searchQuery && searchQuery.trim()) {
      const searchTerm = `%${searchQuery.trim()}%`;
      whereConditions.push(
        `(name ILIKE $${paramIndex} OR description ILIKE $${paramIndex} OR category ILIKE $${paramIndex})`
      );
      params.push(searchTerm);
      paramIndex++;
    }

    // Category filter
    if (filters.categories && filters.categories.length > 0) {
      const placeholders = filters.categories.map(() => `$${paramIndex++}`).join(',');
      whereConditions.push(`category IN (${placeholders})`);
      params.push(...filters.categories);
    }

    // Type filter
    if (filters.types && filters.types.length > 0) {
      const placeholders = filters.types.map(() => `$${paramIndex++}`).join(',');
      whereConditions.push(`type IN (${placeholders})`);
      params.push(...filters.types);
    }

    // Auth method filter
    if (filters.authMethods && filters.authMethods.length > 0) {
      const authConditions = filters.authMethods.map(() => {
        const placeholder = `$${paramIndex++}`;
        return `auth_methods::text ILIKE '%' || ${placeholder} || '%'`;
      }).join(' OR ');
      whereConditions.push(`(${authConditions})`);
      params.push(...filters.authMethods);
    }

    const sql = `
      SELECT COUNT(*) as total
      FROM connector_metadata
      WHERE ${whereConditions.join(' AND ')}
    `;

    return { sql, params };
  }

  /**
   * Get all available categories
   * @returns {Promise<Array>} List of categories
   */
  async getCategories() {
    try {
      const result = await query(
        `SELECT DISTINCT category 
         FROM connector_metadata 
         WHERE is_active = true AND category IS NOT NULL
         ORDER BY category ASC`
      );

      return result.rows.map(row => row.category);
    } catch (error) {
      console.error('Error getting categories:', error.message);
      throw new Error(`Failed to get categories: ${error.message}`);
    }
  }

  /**
   * Get all available auth methods
   * @returns {Promise<Array>} List of auth methods
   */
  async getAuthMethods() {
    try {
      const result = await query(
        `SELECT DISTINCT jsonb_array_elements_text(auth_methods::jsonb) as auth_method
         FROM connector_metadata 
         WHERE is_active = true AND auth_methods IS NOT NULL
         ORDER BY auth_method ASC`
      );

      return result.rows.map(row => row.auth_method);
    } catch (error) {
      console.error('Error getting auth methods:', error.message);
      throw new Error(`Failed to get auth methods: ${error.message}`);
    }
  }

  /**
   * Get all connector types
   * @returns {Promise<Array>} List of types
   */
  async getConnectorTypes() {
    try {
      const result = await query(
        `SELECT DISTINCT type 
         FROM connector_metadata 
         WHERE is_active = true AND type IS NOT NULL
         ORDER BY type ASC`
      );

      return result.rows.map(row => row.type);
    } catch (error) {
      console.error('Error getting connector types:', error.message);
      throw new Error(`Failed to get connector types: ${error.message}`);
    }
  }

  /**
   * Get all available filter options
   * @returns {Promise<Object>} Object with categories, types, and auth methods
   */
  async getFilterOptions() {
    try {
      const [categories, types, authMethods] = await Promise.all([
        this.getCategories(),
        this.getConnectorTypes(),
        this.getAuthMethods(),
      ]);

      return {
        categories,
        types,
        authMethods,
      };
    } catch (error) {
      console.error('Error getting filter options:', error.message);
      throw new Error(`Failed to get filter options: ${error.message}`);
    }
  }

  /**
   * Get connector by ID
   * @param {string} connectorId - Connector ID
   * @returns {Promise<Object>} Connector metadata
   */
  async getConnectorById(connectorId) {
    try {
      const result = await query(
        `SELECT 
          id,
          name,
          description,
          icon_url,
          category,
          type,
          auth_methods,
          required_fields,
          documentation_url,
          version,
          created_at,
          updated_at
         FROM connector_metadata
         WHERE id = $1 AND is_active = true`,
        [connectorId]
      );

      if (result.rows.length === 0) {
        throw new Error(`Connector not found: ${connectorId}`);
      }

      return result.rows[0];
    } catch (error) {
      console.error(`Error getting connector ${connectorId}:`, error.message);
      throw new Error(`Failed to get connector: ${error.message}`);
    }
  }

  /**
   * Get connectors by category
   * @param {string} category - Category name
   * @param {Object} pagination - Pagination options
   * @returns {Promise<Object>} Connectors in category
   */
  async getConnectorsByCategory(category, pagination = {}) {
    try {
      const limit = Math.min(pagination.limit || this.defaultLimit, this.maxLimit);
      const offset = pagination.offset || 0;

      const result = await query(
        `SELECT 
          id,
          name,
          description,
          icon_url,
          category,
          type,
          auth_methods,
          required_fields,
          documentation_url,
          version,
          created_at,
          updated_at
         FROM connector_metadata
         WHERE category = $1 AND is_active = true
         ORDER BY name ASC
         LIMIT $2 OFFSET $3`,
        [category, limit, offset]
      );

      const countResult = await query(
        `SELECT COUNT(*) as total FROM connector_metadata WHERE category = $1 AND is_active = true`,
        [category]
      );

      const total = parseInt(countResult.rows[0].total, 10);

      return {
        connectors: result.rows,
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      };
    } catch (error) {
      console.error(`Error getting connectors by category ${category}:`, error.message);
      throw new Error(`Failed to get connectors by category: ${error.message}`);
    }
  }

  /**
   * Get connectors by type
   * @param {string} type - Connector type (source, destination, transform)
   * @param {Object} pagination - Pagination options
   * @returns {Promise<Object>} Connectors of type
   */
  async getConnectorsByType(type, pagination = {}) {
    try {
      const limit = Math.min(pagination.limit || this.defaultLimit, this.maxLimit);
      const offset = pagination.offset || 0;

      const result = await query(
        `SELECT 
          id,
          name,
          description,
          icon_url,
          category,
          type,
          auth_methods,
          required_fields,
          documentation_url,
          version,
          created_at,
          updated_at
         FROM connector_metadata
         WHERE type = $1 AND is_active = true
         ORDER BY name ASC
         LIMIT $2 OFFSET $3`,
        [type, limit, offset]
      );

      const countResult = await query(
        `SELECT COUNT(*) as total FROM connector_metadata WHERE type = $1 AND is_active = true`,
        [type]
      );

      const total = parseInt(countResult.rows[0].total, 10);

      return {
        connectors: result.rows,
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      };
    } catch (error) {
      console.error(`Error getting connectors by type ${type}:`, error.message);
      throw new Error(`Failed to get connectors by type: ${error.message}`);
    }
  }

  /**
   * Get total connector count
   * @returns {Promise<number>} Total number of active connectors
   */
  async getTotalConnectorCount() {
    try {
      const result = await query(
        `SELECT COUNT(*) as total FROM connector_metadata WHERE is_active = true`
      );

      return parseInt(result.rows[0].total, 10);
    } catch (error) {
      console.error('Error getting total connector count:', error.message);
      throw new Error(`Failed to get total connector count: ${error.message}`);
    }
  }

  /**
   * Get connector statistics
   * @returns {Promise<Object>} Statistics about connectors
   */
  async getConnectorStats() {
    try {
      const result = await query(
        `SELECT 
          COUNT(*) as total_connectors,
          COUNT(DISTINCT category) as total_categories,
          COUNT(DISTINCT type) as total_types,
          COUNT(CASE WHEN type = 'source' THEN 1 END) as source_count,
          COUNT(CASE WHEN type = 'destination' THEN 1 END) as destination_count,
          COUNT(CASE WHEN type = 'transform' THEN 1 END) as transform_count
         FROM connector_metadata
         WHERE is_active = true`
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error getting connector stats:', error.message);
      throw new Error(`Failed to get connector stats: ${error.message}`);
    }
  }
}

module.exports = new ConnectorSearchService();
