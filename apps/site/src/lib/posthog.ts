/**
 * PostHog for the dashboard: product analytics + web analytics (autocapture pageviews), feature flags,
 * error tracking (uncaught errors and unhandled rejections), surveys, and the Support widget.
 *
 * Lumina is public: anonymous visitors, pageviews and web analytics. Session replay stays off.
 *
 * Users are identified by their GenofX user id, with name and email as person properties, so per-user activity
 * shows the person's name in PostHog instead of an anonymous id.
 */
import posthog from 'posthog-js';

// The project key is public (write-only). Set VITE_POSTHOG_KEY to override.
const KEY = ((import.meta.env.VITE_POSTHOG_KEY as string | undefined) || 'phc_sL9q5MgKKXneCRQ3aMXFdnnXYQFRafyCaTb6f26XgaoU');
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://eu.i.posthog.com';
let ready = false;


export function initPostHog() {
  if (ready || !KEY) return;
  posthog.init(KEY, {
    api_host: HOST,
    ui_host: 'https://eu.posthog.com',
    person_profiles: 'identified_only',
    capture_pageview: true,
    capture_pageleave: true,
    autocapture: true,
    disable_session_recording: true, // session replay stays off until the consent wording is in place
    persistence: 'localStorage+cookie',
    disable_conversations: true, // PostHog's own widget is off: the dashboard uses its own chat (components/support/SupportChat.tsx)
  });
  // uncaught errors and unhandled promise rejections become error tracking events
  window.addEventListener('error', (e) => { if (e.error) posthog.captureException(e.error); });
  window.addEventListener('unhandledrejection', (e) => posthog.captureException(e.reason));
  ready = true;
}

/** Called after login with the signed-in user. Name and email are person properties (visible in PostHog). */
export function identifyUser(user: { id?: string | number; sub?: string; name?: string; full_name?: string; username?: string; email?: string } | null) {
  if (!ready || !user) return;
  const id = String(user.sub || user.id || '');
  if (!id) return;
  const name = user.full_name || user.name || user.username || undefined;
  posthog.identify(id, { name, email: user.email, username: user.username });
}

/** On sign-out: forget the person so the next visitor starts clean. */
export function resetPostHog() {
  if (ready) posthog.reset();
}

export function isPostHogReady() {
  return ready;
}

export function featureOn(flag: string, fallback = false): boolean {
  if (!ready) return fallback;
  return posthog.isFeatureEnabled(flag) ?? fallback;
}

export { posthog };
