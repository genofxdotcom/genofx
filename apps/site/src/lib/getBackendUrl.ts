/**
 * Shared backend URL resolver for genofx-lumina-project.
 *
 * In PRODUCTION the Lumina nginx config (lumina.conf) already proxies
 *   /api/*   /content/*   /connectors/*   /config/*
 * to localhost:5000 — so we use relative URLs (empty string) and stay
 * same-origin.  This eliminates all CORS issues.
 *
 * In DEVELOPMENT (localhost) we need the absolute URL to the dev backend.
 */
export function getBackendUrl(): string {
  const isProduction =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  if (isProduction) return 'https://api.genofx.com';
  return import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';
}

