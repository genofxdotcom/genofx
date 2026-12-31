/**
 * CloudOSToggle - Toggle between Dashboard and Cloud OS view modes
 * 
 * Allows users to switch between the traditional dashboard sidebar view
 * and the full Cloud OS streaming desktop view.
 * 
 * Persists preference to localStorage and syncs to backend settings.
 * Shows in settings/appearance section.
 */

import React, { useCallback } from "react";
import { Monitor, Cloud } from "phosphor-react";
import { useLayoutMode, type LayoutMode } from "@/hooks/useLayout";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface CloudOSToggleProps {
  /** Compact mode for inline use (no card wrapper) */
  compact?: boolean;
  /** Callback when mode changes */
  onChange?: (mode: LayoutMode) => void;
}

export function CloudOSToggle({ compact = false, onChange }: CloudOSToggleProps) {
  const { layoutMode, setLayoutMode } = useLayoutMode();
  const authFetch = useAuthFetch();

  const handleModeChange = useCallback(async (mode: LayoutMode) => {
    setLayoutMode(mode);
    onChange?.(mode);

    // Persist to backend
    try {
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layout_mode: mode })
      });
    } catch (error) {
      // Non-critical - localStorage already persisted
      if (error instanceof Error && error.message !== "Unauthorized") {
        console.warn("[CloudOSToggle] Failed to persist layout mode to backend");
      }
    }
  }, [setLayoutMode, onChange, authFetch]);

  const content = (
    <div className="grid grid-cols-2 gap-3">
      <button
        onClick={() => handleModeChange('dashboard')}
        className={`flex flex-col gap-2 p-2 rounded-[15px] border-2 transition-all ${
          layoutMode === 'dashboard'
            ? 'border-primary bg-primary/5'
            : 'border-border/50 hover:border-border'
        }`}
        aria-label="Switch to Dashboard view"
        aria-pressed={layoutMode === 'dashboard'}
      >
        <div className="h-16 w-full rounded-[10px] border border-border bg-background/80 overflow-hidden flex">
          {/* Mini sidebar preview */}
          <div className="w-4 h-full bg-muted/50 border-r border-border/50 flex flex-col items-center pt-1 gap-0.5">
            <div className="w-2 h-2 rounded-sm bg-muted-foreground/20" />
            <div className="w-2 h-1.5 rounded-sm bg-muted-foreground/15" />
            <div className="w-2 h-1.5 rounded-sm bg-muted-foreground/15" />
          </div>
          {/* Mini content area */}
          <div className="flex-1 p-1.5 space-y-1">
            <div className="w-full h-1.5 rounded bg-muted-foreground/10" />
            <div className="grid grid-cols-2 gap-1">
              <div className="h-4 rounded bg-muted-foreground/8" />
              <div className="h-4 rounded bg-muted-foreground/8" />
            </div>
          </div>
        </div>
        <div className="flex items-center justify-center gap-1">
          <Monitor className="h-3 w-3 text-muted-foreground" />
          <span className="text-[10px] font-medium">Dashboard</span>
        </div>
      </button>

      <button
        onClick={() => handleModeChange('cloudos')}
        className={`flex flex-col gap-2 p-2 rounded-[15px] border-2 transition-all ${
          layoutMode === 'cloudos'
            ? 'border-primary bg-primary/5'
            : 'border-border/50 hover:border-border'
        }`}
        aria-label="Switch to Cloud OS view"
        aria-pressed={layoutMode === 'cloudos'}
      >
        <div className="h-16 w-full rounded-[10px] border border-border bg-neutral-900 overflow-hidden flex flex-col">
          {/* Mini OS desktop preview */}
          <div className="flex-1 relative p-1">
            {/* Wallpaper hint */}
            <div className="absolute inset-0 bg-gradient-to-br from-blue-900/40 to-sky-900/40 rounded-t-[8px]" />
            {/* Window */}
            <div className="relative w-3/4 h-3/4 mx-auto mt-0.5 bg-white/10 rounded-sm border border-white/20">
              <div className="h-1.5 bg-white/15 rounded-t-sm" />
            </div>
          </div>
          {/* Taskbar */}
          <div className="h-2.5 bg-black/60 border-t border-white/10 flex items-center px-1 gap-0.5">
            <div className="w-1.5 h-1.5 rounded-sm bg-white/30" />
            <div className="w-1.5 h-1.5 rounded-sm bg-white/20" />
            <div className="w-1.5 h-1.5 rounded-sm bg-white/20" />
          </div>
        </div>
        <div className="flex items-center justify-center gap-1">
          <Cloud className="h-3 w-3 text-muted-foreground" />
          <span className="text-[10px] font-medium">Cloud OS</span>
        </div>
      </button>
    </div>
  );

  if (compact) {
    return content;
  }

  return (
    <Card className="subtle-shadow border-border/40 bg-background/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-xs">View Mode</CardTitle>
      </CardHeader>
      <CardContent>
        {content}
        <p className="text-[10px] text-muted-foreground mt-3">
          {layoutMode === 'dashboard'
            ? "Dashboard shows your workspace with sidebar navigation and app pages."
            : "Cloud OS streams a full Linux desktop to your browser. Run any software."}
        </p>
      </CardContent>
    </Card>
  );
}


