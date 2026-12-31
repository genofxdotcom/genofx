/**
 * AppIcon (Stub)
 * Deprecated in Cloud OS Phase 3. Renders a placeholder icon.
 */
import React from 'react';

interface AppIconProps {
  appId?: string;
  appName?: string;
  className?: string;
  [key: string]: any;
}

export const AppIcon: React.FC<AppIconProps> = ({ appName, className = 'h-5 w-5' }) => (
  <div className={`${className} rounded bg-muted/50 flex items-center justify-center text-xs font-medium text-muted-foreground`}>
    {appName?.[0]?.toUpperCase() || '?'}
  </div>
);
