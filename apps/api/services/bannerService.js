const db = require('../config/database');

class BannerService {
  /**
   * Get all active banners ordered by display_order
   */
  async getAllBanners() {
    try {
      const result = await db.query(
        `SELECT id, title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at
         FROM app_store_banners
         WHERE is_active = true
         ORDER BY display_order ASC`
      );
      return result.rows;
    } catch (error) {
      console.error('Error fetching banners:', error);
      throw error;
    }
  }

  /**
   * Get banner by ID
   */
  async getBannerById(bannerId) {
    try {
      const result = await db.query(
        `SELECT id, title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at
         FROM app_store_banners
         WHERE id = $1`,
        [bannerId]
      );
      return result.rows[0] || null;
    } catch (error) {
      console.error('Error fetching banner:', error);
      throw error;
    }
  }

  /**
   * Create new banner
   */
  async createBanner(bannerData) {
    const { title, description, image_url, link_url, cta_text, display_order = 0 } = bannerData;
    
    try {
      const result = await db.query(
        `INSERT INTO app_store_banners (title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id, title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at`,
        [title, description, image_url, link_url, cta_text, display_order]
      );
      return result.rows[0];
    } catch (error) {
      console.error('Error creating banner:', error);
      throw error;
    }
  }

  /**
   * Update banner
   */
  async updateBanner(bannerId, bannerData) {
    const { title, description, image_url, link_url, cta_text, display_order, is_active } = bannerData;
    
    try {
      const result = await db.query(
        `UPDATE app_store_banners
         SET title = COALESCE($1, title),
             description = COALESCE($2, description),
             image_url = COALESCE($3, image_url),
             link_url = COALESCE($4, link_url),
             cta_text = COALESCE($5, cta_text),
             display_order = COALESCE($6, display_order),
             is_active = COALESCE($7, is_active),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $8
         RETURNING id, title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at`,
        [title, description, image_url, link_url, cta_text, display_order, is_active, bannerId]
      );
      return result.rows[0] || null;
    } catch (error) {
      console.error('Error updating banner:', error);
      throw error;
    }
  }

  /**
   * Delete banner
   */
  async deleteBanner(bannerId) {
    try {
      const result = await db.query(
        `DELETE FROM app_store_banners WHERE id = $1 RETURNING id`,
        [bannerId]
      );
      return result.rows[0] ? true : false;
    } catch (error) {
      console.error('Error deleting banner:', error);
      throw error;
    }
  }

  /**
   * Reorder banners
   */
  async reorderBanners(bannerOrder) {
    try {
      // bannerOrder is array of { id, display_order }
      for (const banner of bannerOrder) {
        await db.query(
          `UPDATE app_store_banners SET display_order = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
          [banner.display_order, banner.id]
        );
      }
      return true;
    } catch (error) {
      console.error('Error reordering banners:', error);
      throw error;
    }
  }

  /**
   * Toggle banner active status
   */
  async toggleBannerStatus(bannerId, isActive) {
    try {
      const result = await db.query(
        `UPDATE app_store_banners SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
         RETURNING id, title, description, image_url, link_url, cta_text, display_order, is_active, created_at, updated_at`,
        [isActive, bannerId]
      );
      return result.rows[0] || null;
    } catch (error) {
      console.error('Error toggling banner status:', error);
      throw error;
    }
  }
}

module.exports = new BannerService();
