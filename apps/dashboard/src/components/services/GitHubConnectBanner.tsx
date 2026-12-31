/**
 * GitHubConnectBanner — Shows connect status for Git providers (needed for Build/Pages/Hosting).
 * Covers BOTH GitHub and GitLab. Uses the shared useGitConnections hook (prefetched at login) so the
 * banner shows the TRUE connected state on first render — never a stale "connect" prompt.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { GithubIcon as Github, GitlabIcon as Gitlab } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { gitConnectUrl } from '@/lib/gitConnect';
import { useGitConnections } from '@/hooks/useGitConnections';


export function GitHubConnectBanner() {
  const { github, gitlab, githubConnected, gitlabConnected, anyConnected, loading } = useGitConnections();

  if (loading) return null; // still checking — don't flash the connect prompt

  const ghUser = github[0]?.username || '';
  const glUser = gitlab[0]?.username || '';

  if (anyConnected) {
    return (
      <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-green-500/5 border border-green-500/20 text-xs">
        {githubConnected && <span className="flex items-center gap-1 text-green-600"><HugeiconsIcon icon={Github} className="h-4 w-4" /> @{ghUser}</span>}
        {gitlabConnected && <span className="flex items-center gap-1 text-green-600"><HugeiconsIcon icon={Gitlab} className="h-4 w-4" /> @{glUser}</span>}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-yellow-500/5 border border-yellow-500/20">
      <span className="text-sm text-yellow-700">Connect GitHub or GitLab to deploy from your repositories</span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" className="text-xs h-7 gap-1" onClick={() => { window.location.href = gitConnectUrl('github'); }}>
          <HugeiconsIcon icon={Github} className="h-3.5 w-3.5" /> GitHub
        </Button>
        <Button size="sm" variant="outline" className="text-xs h-7 gap-1" onClick={() => { window.location.href = gitConnectUrl('gitlab'); }}>
          <HugeiconsIcon icon={Gitlab} className="h-3.5 w-3.5" /> GitLab
        </Button>
      </div>
    </div>
  );
}
