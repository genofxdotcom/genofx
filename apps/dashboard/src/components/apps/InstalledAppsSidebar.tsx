/**
 * InstalledAppsSidebar
 *
 * Renders the user's installed apps in the sidebar under a single "Apps" section.
 * Shows up to maxVisible (default 3) items with a "View More" link when count exceeds.
 * Active sessions are indicated by a green dot next to the app name.
 * Each item has a three-dot context menu with Open and Uninstall options.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon as ChevronDown, ArrowRight02Icon as ChevronRight, Delete01Icon as Trash2, MonitorDotIcon as Monitor, MoreVerticalIcon as MoreVertical, PlayIcon as Play } from '@hugeicons/core-free-icons';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { InstalledApp } from '@/hooks/useInstalledApps';

export interface InstalledAppsSidebarProps {
  softwares: InstalledApp[];
  webapps: InstalledApp[];
  maxVisible?: number;
  onLaunch: (app: InstalledApp) => void;
  onUninstall?: (app: InstalledApp) => void;
  activeSessions: string[];
  isCollapsed?: boolean;
}

export function InstalledAppsSidebar({
  softwares,
  webapps,
  maxVisible = 5,
  onLaunch,
  onUninstall,
  activeSessions,
  isCollapsed,
}: InstalledAppsSidebarProps) {
  const [appsOpen, setAppsOpen] = useState(true);

  // Combine all apps (webapps primary, softwares as fallback for any stragglers)
  const allApps = [...webapps, ...softwares];
  const visibleApps = allApps.slice(0, maxVisible);
  const hasMore = allApps.length > maxVisible;

  // Collapsed mode — show icons only (no labels, no section headers)
  if (isCollapsed) {
    if (allApps.length === 0) return null;
    return (
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            {allApps.slice(0, 6).map((app) => (
              <SidebarMenuItem key={app.app_slug}>
                <SidebarMenuButton
                  onClick={() => onLaunch(app)}
                  tooltip={app.name}
                  className="flex items-center justify-center h-8 w-8 p-0 mx-auto rounded-lg transition-colors hover:bg-sidebar-accent relative"
                >
                  {app.icon_url ? (
                    <img
                      src={app.icon_url}
                      alt={app.name}
                      className="h-4 w-4 rounded object-contain"
                    />
                  ) : (
                    <HugeiconsIcon icon={Monitor} className="h-4 w-4 text-sky-400"  />
                  )}
                  {activeSessions.includes(app.app_slug) && (
                    <span className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-green-500" />
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  return (
    <SidebarGroup>
      <SidebarGroupLabel
        className="text-[11px] uppercase  text-muted-foreground/70 flex items-center gap-1 cursor-pointer select-none"
        onClick={() => setAppsOpen((prev) => !prev)}
      >
        {appsOpen ? (
          <HugeiconsIcon icon={ChevronDown} className="h-3 w-3 flex-shrink-0"  />
        ) : (
          <HugeiconsIcon icon={ChevronRight} className="h-3 w-3 flex-shrink-0"  />
        )}
        Apps
      </SidebarGroupLabel>

      {appsOpen && (
        <SidebarGroupContent>
          <SidebarMenu>
            {visibleApps.length === 0 ? (
              <SidebarMenuItem>
                <SidebarMenuButton className="text-muted-foreground">
                  <HugeiconsIcon icon={Monitor} className="h-4 w-4"  />
                  <span className="text-xs">No apps installed</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : (
              visibleApps.map((app) => (
                <InstalledAppItem
                  key={app.app_slug}
                  app={app}
                  isActive={activeSessions.includes(app.app_slug)}
                  onLaunch={onLaunch}
                  onUninstall={onUninstall}
                />
              ))
            )}
            {hasMore && (
              <SidebarMenuItem>
                <Link
                  to="/apps"
                  className="block w-full text-left px-3 py-1.5 text-[11px] font-medium text-primary/80 hover:text-primary transition-colors"
                >
                  View More
                </Link>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  );
}

/**
 * Individual installed app item in the sidebar.
 * Shows icon (16px img or fallback), name, green dot if active,
 * and a three-dot context menu on hover with Open/Uninstall options.
 */
function InstalledAppItem({
  app,
  isActive,
  onLaunch,
  onUninstall,
}: {
  app: InstalledApp;
  isActive: boolean;
  onLaunch: (app: InstalledApp) => void;
  onUninstall?: (app: InstalledApp) => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={() => onLaunch(app)}
        tooltip={app.name}
        className="group/app flex items-center gap-2.5 h-9 px-3 py-2 rounded-xl transition-colors hover:bg-sidebar-accent"
      >
        {/* App Icon — 16px */}
        {app.icon_url ? (
          <img
            src={app.icon_url}
            alt={app.name}
            className="h-4 w-4 rounded flex-shrink-0 object-contain"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
              (e.target as HTMLImageElement).nextElementSibling?.classList.remove('hidden');
            }}
          />
        ) : (
          <HugeiconsIcon icon={Monitor} className="h-4 w-4 text-sky-400 flex-shrink-0"  />
        )}
        {/* Fallback icon (hidden, shown on img error) */}
        {app.icon_url && (
          <HugeiconsIcon icon={Monitor} className="h-4 w-4 text-sky-400 flex-shrink-0 hidden"  />
        )}

        {/* App Name */}
        <span className="truncate text-[13px] font-medium opacity-90 flex-1">
          {app.name}
        </span>

        {/* Green dot for active sessions */}
        {isActive && (
          <span
            className="h-2 w-2 rounded-full bg-green-500 flex-shrink-0"
            title="Running"
          />
        )}

        {/* Three-dot menu */}
        <div className="opacity-0 group-hover/app:opacity-100 transition-opacity ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60"
                onClick={(e) => e.stopPropagation()}
              >
                <HugeiconsIcon icon={MoreVertical} className="h-4 w-4"  />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => onLaunch(app)}>
                <HugeiconsIcon icon={Play} className="h-3 w-3 mr-2"  /> Open
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onUninstall?.(app)}
                className="text-destructive"
              >
                <HugeiconsIcon icon={Trash2} className="h-3 w-3 mr-2"  /> Uninstall
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
