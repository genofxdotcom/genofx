import { useEffect } from 'react';
import { initPostHog, identifyUser, resetPostHog } from '@/lib/posthog';

/**
 * Starts PostHog (no-op without VITE_POSTHOG_KEY) and keeps the identified person in step with the signed-in user.
 * Checks on mount, on storage events from other tabs, and on a short interval for same-tab sign-in and sign-out.
 */
export function PostHogIdentity() {
  useEffect(() => {
    initPostHog();
    let last = '';
    const sync = () => {
      const token = localStorage.getItem('genofx:token');
      if (!token) { if (last) { resetPostHog(); last = ''; } return; }
      let user: any = null;
      try { user = JSON.parse(localStorage.getItem('genofx:user') || 'null'); } catch { /* malformed */ }
      const key = String(user?.sub || user?.id || '');
      if (key && key !== last) { identifyUser(user); last = key; }
    };
    sync();
    window.addEventListener('storage', sync);
    const t = setInterval(sync, 5000);
    return () => { window.removeEventListener('storage', sync); clearInterval(t); };
  }, []);
  return null;
}
