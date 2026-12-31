import { RefObject, useEffect, useMemo, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, options: Record<string, any>) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
    __genofxTurnstileLoader__?: Promise<void>;
  }
}

type TurnstileSize = "normal" | "compact" | "flexible";

interface UseTurnstileWidgetOptions {
  siteKey: string;
  containerRef: RefObject<HTMLDivElement>;
  theme?: "dark" | "light" | "auto";
  size?: TurnstileSize;
}

function isLocalhostHost() {
  if (typeof window === "undefined") return false;
  return window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (window.__genofxTurnstileLoader__) return window.__genofxTurnstileLoader__;

  window.__genofxTurnstileLoader__ = new Promise((resolve, reject) => {
    const existing = document.getElementById("cf-turnstile-script") as HTMLScriptElement | null;

    const onReady = () => resolve();
    const onFail = () => reject(new Error("Turnstile script failed to load"));

    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener("load", onReady, { once: true });
      existing.addEventListener("error", onFail, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.id = "cf-turnstile-script";
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", onReady, { once: true });
    script.addEventListener("error", onFail, { once: true });
    document.head.appendChild(script);
  });

  return window.__genofxTurnstileLoader__;
}

export function useTurnstileWidget({
  siteKey,
  containerRef,
  theme = "dark",
  size = "flexible",
}: UseTurnstileWidgetOptions) {
  const [token, setToken] = useState<string>("");
  const [scriptReady, setScriptReady] = useState(false);
  const [widgetError, setWidgetError] = useState(false);
  const widgetIdRef = useRef<string | null>(null);

  const shouldUseTurnstile = useMemo(() => !!siteKey && !isLocalhostHost(), [siteKey]);

  useEffect(() => {
    if (!shouldUseTurnstile) {
      setScriptReady(true);
      setWidgetError(false);
      return;
    }

    let cancelled = false;
    loadTurnstileScript()
      .then(() => {
        if (!cancelled) setScriptReady(true);
      })
      .catch((error) => {
        console.error("[Turnstile] Script load failed:", error);
        if (!cancelled) {
          setScriptReady(false);
          setWidgetError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [shouldUseTurnstile]);

  useEffect(() => {
    if (!shouldUseTurnstile || !scriptReady || !containerRef.current || !window.turnstile) return;

    try {
      if (widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }

      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme,
        size,
        callback: (nextToken: string) => {
          setToken(nextToken || "");
          setWidgetError(false);
        },
        "expired-callback": () => setToken(""),
        "error-callback": () => {
          setToken("");
          setWidgetError(true);
        },
      });
      setWidgetError(false);
    } catch (error) {
      console.error("[Turnstile] Widget render failed:", error);
      setWidgetError(true);
    }

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [containerRef, scriptReady, shouldUseTurnstile, siteKey, size, theme]);

  const reset = () => {
    setToken("");
    if (widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
    }
  };

  const isWidgetActive = shouldUseTurnstile && scriptReady && !!widgetIdRef.current && !widgetError;
  const requiresToken = isWidgetActive;

  return {
    token,
    reset,
    shouldUseTurnstile,
    isWidgetActive,
    requiresToken,
    widgetError,
  };
}
