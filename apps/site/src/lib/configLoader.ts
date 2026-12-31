/**
 * Runtime Configuration Loader for Genofx Lumina
 *
 * Previously fetched from backend /api/config/public.
 * Now returns static defaults — CMS content is handled by Worker routes.
 */

declare global {
  interface Window {
    __GENOFX_CONFIG__?: Record<string, any>;
  }
}

const STATIC_CONFIG: Record<string, any> = {
  site_name: 'GenofX',
  api_url: 'https://api.genofx.com',
  dashboard_url: 'https://dash.genofx.com',
};

/**
 * Get a specific config value
 */
export function getConfig(key: string): any {
  return STATIC_CONFIG[key] || null;
}

/**
 * Initialize app configuration (no-op — config is static now)
 */
export async function initConfig() {
  window.__GENOFX_CONFIG__ = STATIC_CONFIG;
  return STATIC_CONFIG;
}
