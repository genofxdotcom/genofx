import CONFIG from '@/config/env';

export type GitProvider = 'github' | 'gitlab';

/**
 * URL that starts the provider OAuth flow. Passes `return_to` so the callback sends the user BACK to the page
 * they were on (builder, hosting, functions…) instead of always dumping them on /settings. The backend
 * validates it as a same-origin path (no open redirect).
 */
export function gitConnectUrl(provider: GitProvider): string {
  const token = localStorage.getItem('genofx:token');
  let userId = '';
  try { userId = JSON.parse(atob((token?.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/'))).sub || ''; }
  catch { userId = localStorage.getItem('genofx:userId') || ''; }
  const here = window.location.pathname + window.location.search.replace(/([?&])(github|gitlab)=connected&?/g, '$1').replace(/[?&]$/, '');
  return `${CONFIG.API_BASE}/api/${provider}/auth?user_id=${encodeURIComponent(userId)}&return_to=${encodeURIComponent(here)}`;
}
