/**
 * Template Service
 * App template management, installations, and reviews
 */

const { Pool } = require('pg');
const crypto = require('crypto');

class TemplateService {
    constructor(pool) {
        this.pool = pool;
    }

    /**
     * Create new app template
     */
    async createTemplate({
        workspace_id,
        creator_id,
        name,
        description,
        category,
        tags = [],
        manifest,
        files = [],
        components = [],
        preview_url,
        is_official = false
    }) {
        const templateId = `tmpl_${crypto.randomBytes(16).toString('hex')}`;

        const result = await this.pool.query(
            `INSERT INTO app_templates 
             (id, workspace_id, creator_id, name, description, category, tags, manifest, files, components, preview_url, is_official)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             RETURNING *`,
            [templateId, workspace_id, creator_id, name, description, category, tags, JSON.stringify(manifest), JSON.stringify(files), JSON.stringify(components), preview_url, is_official]
        );

        return result.rows[0];
    }

    /**
     * Get template by ID
     */
    async getTemplate(templateId) {
        const result = await this.pool.query(
            `SELECT * FROM app_templates WHERE id = $1`,
            [templateId]
        );

        return result.rows[0] || null;
    }

    /**
     * Browse templates with filters
     */
    async browseTemplates({
        category,
        tags = [],
        is_official,
        is_featured,
        search,
        limit = 20,
        offset = 0,
        sort_by = 'install_count'
    } = {}) {
        let query = `SELECT * FROM app_templates WHERE 1=1`;
        const params = [];
        let paramIndex = 1;

        if (category) {
            query += ` AND category = $${paramIndex++}`;
            params.push(category);
        }

        if (tags.length > 0) {
            query += ` AND tags && $${paramIndex++}`;
            params.push(tags);
        }

        if (is_official !== undefined) {
            query += ` AND official = $${paramIndex++}`;
            params.push(is_official);
        }

        if (is_featured !== undefined) {
            query += ` AND featured = $${paramIndex++}`;
            params.push(is_featured);
        }

        if (search) {
            query += ` AND (name ILIKE $${paramIndex} OR description ILIKE $${paramIndex})`;
            params.push(`%${search}%`);
            paramIndex++;
        }

        // Sorting
        const sortOptions = {
            'install_count': 'install_count DESC',
            'rating': 'rating DESC',
            'recent': 'created_at DESC',
            'name': 'name ASC'
        };

        query += ` ORDER BY ${sortOptions[sort_by] || sortOptions.install_count}`;
        query += ` LIMIT $${paramIndex++} OFFSET $${paramIndex}`;
        params.push(limit, offset);

        const result = await this.pool.query(query, params);
        return result.rows;
    }

    /**
     * Install template for workspace
     */
    async installTemplate({
        template_id,
        workspace_id,
        user_id,
        app_id,
        customizations = {}
    }) {
        const installId = `inst_${crypto.randomBytes(16).toString('hex')}`;

        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            // Get template
            const template = await client.query(
                `SELECT * FROM app_templates WHERE id = $1`,
                [template_id]
            );

            if (template.rows.length === 0) {
                throw new Error('Template not found');
            }

            const templateData = template.rows[0];

            // Record installation
            await client.query(
                `INSERT INTO template_installations 
                 (id, template_id, workspace_id, user_id, app_id, customizations, version_installed)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [installId, template_id, workspace_id, user_id, app_id, JSON.stringify(customizations), templateData.version || '1.0.0']
            );

            // Increment install count
            await client.query(
                `UPDATE app_templates SET install_count = install_count + 1 WHERE id = $1`,
                [template_id]
            );

            await client.query('COMMIT');

            return {
                installId,
                template: templateData,
                customizations
            };

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Get installation history
     */
    async getInstallations(workspace_id, { user_id } = {}) {
        let query = `
            SELECT ti.*, t.name as template_name, t.category 
            FROM template_installations ti
            JOIN app_templates t ON ti.template_id = t.id
            WHERE ti.workspace_id = $1
        `;
        const params = [workspace_id];

        if (user_id) {
            query += ` AND ti.user_id = $2`;
            params.push(user_id);
        }

        query += ` ORDER BY ti.installed_at DESC`;

        const result = await this.pool.query(query, params);
        return result.rows;
    }

    /**
     * Add review for template
     */
    async addReview({
        template_id,
        user_id,
        rating,
        review_text
    }) {
        const reviewId = `rev_${crypto.randomBytes(16).toString('hex')}`;

        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            // Add review
            await client.query(
                `INSERT INTO template_reviews (id, template_id, user_id, rating, review_text)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (template_id, user_id) DO UPDATE 
                 SET rating = $4, review_text = $5, updated_at = NOW()`,
                [reviewId, template_id, user_id, rating, review_text]
            );

            // Recalculate average rating
            const avgResult = await client.query(
                `SELECT AVG(rating)::numeric(3,2) as avg_rating, COUNT(*) as review_count
                 FROM template_reviews WHERE template_id = $1`,
                [template_id]
            );

            const { avg_rating, review_count } = avgResult.rows[0];

            await client.query(
                `UPDATE app_templates 
                 SET average_rating = $1, review_count = $2
                 WHERE id = $3`,
                [avg_rating, review_count, template_id]
            );

            await client.query('COMMIT');

            return { reviewId, avg_rating, review_count };

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Get reviews for template
     */
    async getReviews(template_id, { limit = 50, offset = 0 } = {}) {
        const result = await this.pool.query(
            `SELECT r.*, u.username, u.profilePicture
             FROM template_reviews r
             LEFT JOIN users u ON r.user_id = u.id
             WHERE r.template_id = $1
             ORDER BY r.helpful_count DESC, r.created_at DESC
             LIMIT $2 OFFSET $3`,
            [template_id, limit, offset]
        );

        return result.rows;
    }

    /**
     * Mark review as helpful
     */
    async markReviewHelpful(reviewId) {
        await this.pool.query(
            `UPDATE template_reviews SET helpful_count = helpful_count + 1 WHERE id = $1`,
            [reviewId]
        );
    }

    /**
     * Update template (creator only)
     */
    async updateTemplate(templateId, updates) {
        const allowedFields = ['name', 'description', 'category', 'tags', 'manifest', 'files', 'components', 'preview_url', 'is_featured'];
        const setClauses = [];
        const params = [];
        let paramIndex = 1;

        for (const [key, value] of Object.entries(updates)) {
            if (allowedFields.includes(key)) {
                setClauses.push(`${key} = $${paramIndex++}`);
                // Stringify JSON fields
                if (['manifest', 'files', 'components', 'tags'].includes(key)) {
                    params.push(JSON.stringify(value));
                } else {
                    params.push(value);
                }
            }
        }

        if (setClauses.length === 0) return null;

        params.push(templateId);
        const query = `UPDATE app_templates SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${paramIndex} RETURNING *`;

        const result = await this.pool.query(query, params);
        return result.rows[0] || null;
    }

    /**
     * Delete template
     */
    async deleteTemplate(templateId, userId) {
        const result = await this.pool.query(
            `DELETE FROM app_templates WHERE id = $1 AND creator_id = $2 RETURNING id`,
            [templateId, userId]
        );

        return result.rowCount > 0;
    }
}

module.exports = TemplateService;
