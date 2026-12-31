/**
 * AppIconRenderer (Stub)
 * Deprecated in Cloud OS Phase 3. Renders a placeholder icon.
 */
import React from 'react';

interface AppIconRendererProps {
  app?: any;
  sizeClassName?: string;
  [key: string]: any;
}

export const AppIconRenderer: React.FC<AppIconRendererProps> = ({ app, sizeClassName = 'h-5 w-5' }) => (
  <div className={`${sizeClassName} rounded bg-muted/50 flex items-center justify-center text-xs font-medium text-muted-foreground`}>
    {(app?.name || app?.title)?.[0]?.toUpperCase() || '?'}
  </div>
);
