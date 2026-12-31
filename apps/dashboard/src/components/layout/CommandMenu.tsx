/**
 * CommandMenu — Keyboard-accessible command palette (⌘K / Ctrl+K).
 * Items sourced from config/navItems.ts — edit that file to sync all search UIs.
 */
import * as React from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput,
  CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { useNavigate } from "react-router-dom";
import { mainNavItems, settingsNavItems, type NavItem } from "@/config/navItems";

function ItemRow({ item }: { item: NavItem }) {
  return (
    <>
      {/* ✅ Correct: HugeiconsIcon wraps the Hugeicons data object */}
      <HugeiconsIcon icon={item.icon} className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
      <span className="ml-2 text-sm">{item.title}</span>
      {item.description && (
        <span className="ml-auto text-[10px] text-muted-foreground">{item.description}</span>
      )}
    </>
  );
}

export function CommandMenu() {
  const [open, setOpen] = React.useState(false);
  const navigate = useNavigate();

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen(o => !o); }
    };
    const handleOpen = () => setOpen(true);
    document.addEventListener("keydown", down);
    window.addEventListener("OPEN_COMMAND_MENU", handleOpen);
    return () => {
      document.removeEventListener("keydown", down);
      window.removeEventListener("OPEN_COMMAND_MENU", handleOpen);
    };
  }, []);

  const run = React.useCallback((command: () => unknown) => {
    setOpen(false);
    command();
  }, []);

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search pages, services, settings..." />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>No results found.</CommandEmpty>

        <CommandGroup heading="Navigation">
          {mainNavItems.map(item => (
            <CommandItem key={item.id} onSelect={() => run(() => navigate(item.url))}>
              <ItemRow item={item} />
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Settings">
          {settingsNavItems.map(item => (
            <CommandItem key={item.id} onSelect={() => run(() => navigate(item.url))}>
              <ItemRow item={item} />
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
