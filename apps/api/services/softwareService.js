/**
 * Software Service - Cloud OS Software Management
 * 
 * Manages installed software per workspace and the software catalog.
 * Software is workspace-scoped: each workspace has its own set of installed programs.
 * 
 * The catalog contains all available Cloud OS programs (Blender, VS Code, etc.)
 * that users can install from the App Store page in the dashboard.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// Track table initialization
let tablesReady = false;

/**
 * Ensure software tables exist
 */
async function ensureTables() {
  if (tablesReady) return;

  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS software_catalog (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        description TEXT,
        icon_url VARCHAR(512),
        category VARCHAR(100) NOT NULL DEFAULT 'Utilities',
        size_mb INT DEFAULT 0,
        install_command TEXT,
        version VARCHAR(50),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS workspace_installed_software (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        workspace_id VARCHAR(255) NOT NULL,
        software_id UUID NOT NULL REFERENCES software_catalog(id) ON DELETE CASCADE,
        installed_by VARCHAR(255),
        installed_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(workspace_id, software_id)
      )
    `);

    await db.query('CREATE INDEX IF NOT EXISTS idx_wis_workspace ON workspace_installed_software(workspace_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_wis_software ON workspace_installed_software(software_id)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_sc_category ON software_catalog(category)');
    await db.query('CREATE INDEX IF NOT EXISTS idx_sc_slug ON software_catalog(slug)');

    tablesReady = true;
    log.info('[SoftwareService] Tables ensured');
  } catch (error) {
    log.error('[SoftwareService] Failed to ensure tables', { error: error.message });
    throw error;
  }
}

/**
 * Get all installed software for a workspace
 * @param {string} workspaceId
 * @returns {Array} List of installed software with catalog details
 */
async function getInstalledSoftware(workspaceId) {
  await ensureTables();

  if (!workspaceId) {
    throw new Error('Workspace ID is required');
  }

  try {
    const result = await db.query(
      `SELECT sc.*, wis.installed_at, wis.installed_by
       FROM workspace_installed_software wis
       JOIN software_catalog sc ON sc.id = wis.software_id
       WHERE wis.workspace_id = $1
       ORDER BY wis.installed_at DESC`,
      [workspaceId]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      iconUrl: row.icon_url,
      category: row.category,
      sizeMb: row.size_mb,
      installCommand: row.install_command,
      version: row.version,
      installedAt: row.installed_at,
      installedBy: row.installed_by
    }));
  } catch (error) {
    log.error('[SoftwareService] Failed to get installed software', { workspaceId, error: error.message });
    throw error;
  }
}

/**
 * Install software to a workspace
 * @param {string} workspaceId
 * @param {string} softwareId - UUID of the software from catalog
 * @param {string} userId - Who installed it
 * @returns {Object} Installation record
 */
async function installSoftware(workspaceId, softwareId, userId) {
  await ensureTables();

  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!softwareId) throw new Error('Software ID is required');

  try {
    // Verify software exists in catalog
    const catalogCheck = await db.query(
      'SELECT id, name, slug FROM software_catalog WHERE id = $1 AND is_active = true',
      [softwareId]
    );

    if (catalogCheck.rows.length === 0) {
      throw new Error('Software not found in catalog or is inactive');
    }

    // Install (upsert to handle re-installs)
    const result = await db.query(
      `INSERT INTO workspace_installed_software (workspace_id, software_id, installed_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, software_id) DO UPDATE SET installed_at = NOW(), installed_by = $3
       RETURNING *`,
      [workspaceId, softwareId, userId]
    );

    log.info('[SoftwareService] Software installed', {
      workspaceId,
      softwareId,
      softwareName: catalogCheck.rows[0].name,
      userId
    });

    return {
      id: result.rows[0].id,
      workspaceId: result.rows[0].workspace_id,
      softwareId: result.rows[0].software_id,
      softwareName: catalogCheck.rows[0].name,
      installedAt: result.rows[0].installed_at
    };
  } catch (error) {
    log.error('[SoftwareService] Failed to install software', {
      workspaceId, softwareId, error: error.message
    });
    throw error;
  }
}

/**
 * Uninstall software from a workspace
 * @param {string} workspaceId
 * @param {string} softwareId
 */
async function uninstallSoftware(workspaceId, softwareId) {
  await ensureTables();

  if (!workspaceId) throw new Error('Workspace ID is required');
  if (!softwareId) throw new Error('Software ID is required');

  try {
    const result = await db.query(
      `DELETE FROM workspace_installed_software
       WHERE workspace_id = $1 AND software_id = $2
       RETURNING *`,
      [workspaceId, softwareId]
    );

    if (result.rowCount === 0) {
      throw new Error('Software not installed in this workspace');
    }

    log.info('[SoftwareService] Software uninstalled', { workspaceId, softwareId });

    return { success: true, softwareId };
  } catch (error) {
    log.error('[SoftwareService] Failed to uninstall software', {
      workspaceId, softwareId, error: error.message
    });
    throw error;
  }
}

/**
 * Get the full software catalog
 * @param {Object} options - Filter options
 * @param {string} options.category - Filter by category
 * @param {string} options.search - Search by name
 * @param {string} options.workspaceId - Include installed status for workspace
 * @returns {Array} Software catalog entries
 */
async function getSoftwareCatalog({ category, search, workspaceId } = {}) {
  await ensureTables();

  try {
    const params = [];
    let paramIndex = 1;

    let query = `SELECT sc.*`;

    if (workspaceId) {
      query += `, CASE WHEN wis.id IS NOT NULL THEN true ELSE false END AS is_installed`;
    }

    query += ` FROM software_catalog sc`;

    if (workspaceId) {
      query += ` LEFT JOIN workspace_installed_software wis ON wis.software_id = sc.id AND wis.workspace_id = $${paramIndex}`;
      params.push(workspaceId);
      paramIndex++;
    }

    query += ` WHERE sc.is_active = true`;

    if (category) {
      query += ` AND sc.category = $${paramIndex}`;
      params.push(category);
      paramIndex++;
    }

    if (search) {
      query += ` AND (sc.name ILIKE $${paramIndex} OR sc.description ILIKE $${paramIndex})`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    query += ' ORDER BY sc.name ASC';

    const result = await db.query(query, params);

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      iconUrl: row.icon_url,
      category: row.category,
      sizeMb: row.size_mb,
      installCommand: row.install_command,
      version: row.version,
      isInstalled: row.is_installed || false
    }));
  } catch (error) {
    log.error('[SoftwareService] Failed to get catalog', { error: error.message });
    throw error;
  }
}

/**
 * Get available categories
 * @returns {Array} List of category names
 */
async function getCategories() {
  await ensureTables();

  try {
    const result = await db.query(
      `SELECT DISTINCT category FROM software_catalog WHERE is_active = true ORDER BY category`
    );
    return result.rows.map(r => r.category);
  } catch (error) {
    log.error('[SoftwareService] Failed to get categories', { error: error.message });
    throw error;
  }
}

module.exports = {
  getInstalledSoftware,
  installSoftware,
  uninstallSoftware,
  getSoftwareCatalog,
  getCategories,
  ensureTables
};
