/**
 * MultiRepoSelector — account-aware GitHub + GitLab repository picker (Hosting / Pages / Functions).
 *
 * A trigger button + popover around the shared <RepoBrowser>, which owns account tabs, server-side search over
 * the FULL repo index, infinite scroll and the connect / reconnect / install states. Public API unchanged:
 *
 *   <MultiRepoSelector
 *     value={selectedRepo}           // single: full_name
 *     values={selectedRepos}         // multi: string[] of full_names
 *     onSelect={(repo) => …}         // single
 *     onMultiSelect={(repos) => …}   // multi
 *     multiSelect={false} />
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowUpDownIcon as ChevronsUpDown } from '@hugeicons/core-free-icons';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RepoBrowser } from '@/components/git/RepoBrowser';
import type { GitRepo } from '@/hooks/useGitRepos';

export interface RepoOption {
  full_name: string;
  name?: string;
  private?: boolean;
  default_branch?: string;
  html_url?: string;
  clone_url?: string;
  language?: string | null;
  provider: 'github' | 'gitlab';
  account_id: string; // id of the GitAccount
}

interface MultiRepoSelectorProps {
  value?: string;
  values?: string[];
  onSelect?: (repo: RepoOption) => void;
  onMultiSelect?: (repos: RepoOption[]) => void;
  multiSelect?: boolean;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function MultiRepoSelector({
  value, values = [], onSelect, onMultiSelect, multiSelect = false, placeholder = 'Select repository…', disabled, className,
}: MultiRepoSelectorProps) {
  const [open, setOpen] = useState(false);
  const picked = useRef<Map<string, RepoOption>>(new Map());   // multi: full option objects chosen so far

  // The parent only tracks full_names, so mark both providers' keys; the browser matches on provider:full_name.
  const selectedKeys = useMemo(() => {
    const names = multiSelect ? values : value ? [value] : [];
    const s = new Set<string>();
    names.forEach((n) => { s.add(`github:${n}`); s.add(`gitlab:${n}`); });
    return s;
  }, [multiSelect, value, values]);

  const onToggle = useCallback((r: GitRepo, accountId: string) => {
    const opt: RepoOption = {
      full_name: r.full_name, name: r.name, private: r.private, default_branch: r.default_branch,
      html_url: r.html_url, clone_url: r.clone_url || r.html_url, language: r.language, provider: r.provider, account_id: accountId,
    };
    if (!multiSelect) { onSelect?.(opt); setOpen(false); return; }
    const m = picked.current;
    if (values.includes(r.full_name)) m.delete(r.full_name); else m.set(r.full_name, opt);
    const keep = new Set(values.includes(r.full_name) ? values.filter((n) => n !== r.full_name) : [...values, r.full_name]);
    onMultiSelect?.([...m.values()].filter((x) => keep.has(x.full_name)));
  }, [multiSelect, onSelect, onMultiSelect, values]);

  const displayValue = multiSelect
    ? (values.length ? `${values.length} repo${values.length > 1 ? 's' : ''} selected` : '')
    : (value || '');

  return (
    <div className={className}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
            className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border/40 bg-card/20 px-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-50">
            <span className={`truncate ${displayValue ? '' : 'text-muted-foreground'}`}>{displayValue || placeholder}</span>
            <HugeiconsIcon icon={ChevronsUpDown} className="h-3.5 w-3.5 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[360px] p-3" align="start">
          <RepoBrowser mode={multiSelect ? 'multi' : 'single'} selectedKeys={selectedKeys} onToggle={onToggle} autoFocus />
        </PopoverContent>
      </Popover>
    </div>
  );
}
