/**
 * Analytics context. The name is historical: this now runs on PostHog (src/lib/posthog.ts).
 * identify / track / reset keep their old signatures so existing callers work unchanged.
 */
import React, { createContext, useContext, useEffect, ReactNode, useState } from 'react';
import { initPostHog, isPostHogReady, identifyUser, resetPostHog, posthog } from '@/lib/posthog';

interface AnalyticsContextType {
  identify: (userId: string, userName?: string) => void;
  track: (event: string, properties?: Record<string, any>) => void;
  reset: () => void;
  setGlobalProperties: (properties: Record<string, any>) => void;
  clearGlobalProperties: () => void;
  trackOnce: (event: string, properties?: Record<string, any>) => void;
  isReady: boolean;
}

const noop = () => {};
const AnalyticsContext = createContext<AnalyticsContextType>({
  identify: noop, track: noop, reset: noop, setGlobalProperties: noop, clearGlobalProperties: noop, trackOnce: noop, isReady: false,
});

export const useInsightFlare = () => useContext(AnalyticsContext);

interface InsightFlareProviderProps {
  children: ReactNode;
  enabled?: boolean;
}

export const InsightFlareProvider: React.FC<InsightFlareProviderProps> = ({ children, enabled = true }) => {
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    initPostHog();
    setIsReady(isPostHogReady());
  }, [enabled]);

  const value: AnalyticsContextType = {
    isReady,
    identify: (userId, userName) => {
      if (!isReady || !userId) return;
      identifyUser({ id: userId, name: userName, username: userName });
    },
    track: (event, properties) => { if (isReady) posthog.capture(event, properties); },
    trackOnce: (event, properties) => {
      if (!isReady) return;
      const k = `gfx_once_${event}`;
      if (sessionStorage.getItem(k)) return;
      sessionStorage.setItem(k, '1');
      posthog.capture(event, properties);
    },
    reset: () => resetPostHog(),
    setGlobalProperties: (p) => { if (isReady) posthog.register(p); },
    clearGlobalProperties: noop,
  };
  return <AnalyticsContext.Provider value={value}>{children}</AnalyticsContext.Provider>;
};
