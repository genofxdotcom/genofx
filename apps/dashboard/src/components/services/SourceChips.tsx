/**
 * SourceChips — where a service comes from, as two chips under its name: the runtime or framework (brand icon),
 * and the source (GitHub / GitLab repository and branch, Docker image, or uploaded files).
 * Shared by the Functions, Pages and Hosting detail pages.
 */
import { GithubIcon, GitlabIcon, DockerIcon, frameworkIcon } from '@/components/brand/BrandIcons';

export function SourceChips({ runtime, gitUrl, branch, dockerImage, uploaded, runtimeLabel }: {
  runtime?: string; gitUrl?: string | null; branch?: string | null; dockerImage?: string | null; uploaded?: boolean; runtimeLabel?: string;
}) {
  const { Icon, color } = frameworkIcon(runtime || 'node');
  const repo = gitUrl ? gitUrl.replace(/^https?:\/\/(www\.)?(github|gitlab)\.com\//, '').replace(/\.git$/, '') : null;
  const chip = 'inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs ring-1 ring-border/60';
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {runtime !== undefined && (
        <span className={chip}><Icon width={14} height={14} className={color} />{runtimeLabel || runtime}</span>
      )}
      {gitUrl ? (
        <span className={`${chip} text-foreground/80`}>
          {/gitlab/i.test(gitUrl) ? <GitlabIcon width={14} height={14} className="text-[#FC6D26]" /> : <GithubIcon width={14} height={14} className="text-foreground" />}
          {repo}{branch ? <span className="text-muted-foreground"> · {branch}</span> : null}
        </span>
      ) : dockerImage ? (
        <span className={`${chip} text-foreground/80`}><DockerIcon width={14} height={14} className="text-[#2496ED]" />{dockerImage}</span>
      ) : uploaded ? (
        <span className={`${chip} text-muted-foreground`}>Uploaded files</span>
      ) : null}
    </div>
  );
}
