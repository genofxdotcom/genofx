/**
 * App Routing Utilities
 * 
 * Helper functions for app routing and navigation.
 */

// Reserved app IDs that cannot be used for custom apps
const RESERVED_APP_IDS = [
  'store',
  'install',
  'settings',
  'admin',
  'api',
  'auth',
  'dashboard',
  'home',
  'profile',
  'workspace',
];

const getAppDetailPath = (appId: string): string => {
  return `/apps/${appId}`;
};

const getAppInstallPath = (appId: string): string => {
  return `/apps/${appId}/install`;
};

const getAppStorePath = (): string => {
  return '/apps/store';
};

const getAppStoreDetailPath = (appId: string): string => {
  return `/apps/store/${appId}`;
};

/**
 * Normalize app ID by removing special characters and converting to lowercase
 */
export const normalizeAppId = (appId: string): string => {
  return appId.toLowerCase().replace(/[^a-z0-9-]/g, '');
};

/**
 * Validate app ID format
 * Returns object with valid flag and error message if invalid
 */
export const validateAppId = (appId: string): { valid: boolean; error?: string } => {
  if (!appId || appId.length === 0) {
    return { valid: false, error: 'App ID cannot be empty' };
  }
  
  if (!/^[a-z0-9-]+$/.test(appId)) {
    return { valid: false, error: 'App ID must contain only lowercase letters, numbers, and hyphens' };
  }
  
  if (RESERVED_APP_IDS.includes(appId)) {
    return { valid: false, error: `"${appId}" is a reserved app ID` };
  }
  
  return { valid: true };
};

/**
 * Check if app ID is reserved
 */
const isReservedAppId = (appId: string): boolean => {
  return RESERVED_APP_IDS.includes(appId.toLowerCase());
};

/**
 * Resolve app route based on app ID and installation status
 */
export const resolveAppRoute = (appId: string, isInstalled?: boolean): string => {
  const validation = validateAppId(appId);
  if (!validation.valid) {
    return '/apps/store';
  }
  
  // If explicitly marked as not installed, route to store
  if (isInstalled === false) {
    return getAppStoreDetailPath(appId);
  }
  
  // Default to detail page (assumes installed)
  return getAppDetailPath(appId);
};

/**
 * Check if route is an app detail route
 */
const isAppDetailRoute = (pathname: string): boolean => {
  return /^\/apps\/[a-z0-9-]+$/.test(pathname) && !pathname.includes('/store');
};

/**
 * Check if route is an app store detail route
 */
const isAppStoreDetailRoute = (pathname: string): boolean => {
  return /^\/apps\/store\/[a-z0-9-]+$/.test(pathname);
};

/**
 * Extract app ID from route pathname
 */
const extractAppIdFromRoute = (pathname: string): string | null => {
  // Match /apps/{id} or /apps/store/{id}
  const match = pathname.match(/\/apps(?:\/store)?\/([a-z0-9-]+)/);
  return match ? match[1] : null;
};


