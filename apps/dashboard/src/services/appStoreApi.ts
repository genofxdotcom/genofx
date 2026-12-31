/**
 * App Store API (Stub)
 * 
 * The app store system was deprecated in Cloud OS Phase 3.
 * This stub prevents import errors from components that still reference it.
 * These references will be fully removed when the sidebar is rebuilt for Cloud OS.
 */

interface SystemApp {
  id: string;
  name: string;
  slug?: string;
  app_id?: string;
  icon?: string;
  icon_type?: string;
  icon_svg?: string;
  icon_url?: string;
  category?: string;
  status?: string;
}

export const appStoreApi = {
  listSystemApps: async () => ({ data: { apps: [] } }),
  listWorkspaceApps: async (_workspaceId: string) => ({ data: { installs: [], apps: [] } }),
  checkForUpdates: async (_workspaceId: string) => ({ data: { updates: [] } }),
  installApp: async (_workspaceId: string, _appId: string) => ({ success: true }),
  uninstallApp: async (_workspaceId: string, _appId: string) => ({ success: true }),
};
