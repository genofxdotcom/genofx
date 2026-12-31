import { useCallback } from "react";

/**
 * useTheme — Lumina is DARK-ONLY.
 *
 * Light mode and the theme toggle were removed by product decision: the brand is a
 * near-black dark surface, always. `initTheme()` hard-forces dark and strips any stale
 * `.light` class / persisted choice. The hook is kept (same shape) only so existing
 * imports don't break; it always reports dark and its setters are no-ops.
 */
export type ThemeChoice = "light" | "dark" | "system";

function forceDark() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.remove("light");
  root.classList.add("dark");
  root.style.colorScheme = "dark";
}

export function initTheme() {
  // Drop any previously-persisted choice so a returning visitor who once picked light
  // is moved back to the (now only) dark theme.
  try { localStorage.removeItem("lumina-theme"); } catch { /* ignore */ }
  forceDark();
}

export function useTheme() {
  const noop = useCallback(() => { forceDark(); }, []);
  return { choice: "dark" as ThemeChoice, isDark: true, toggle: noop, set: noop };
}
