import { Badge } from '@/components/ui/badge';

export type WorkerRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  /** runtime (node, python...) and, when the app has one, its framework: pick the list icon */
  runtime?: string | null;
  framework?: string | null;
  /** typescript or javascript, from the repository (the icon when no framework is known) */
  language?: string | null;
  /** the favicon of the Worker's own assets (a data URL), or none */
  icon_data?: string | null;
  public_hostname?: string | null;
  git_url?: string | null;
  branch?: string | null;
  root_dir?: string | null;
  last_error?: string | null;
  created_at?: string;
  updated_at?: string;
  wrangler_config?: any;
  env_vars?: Record<string, string> | string | null;
};

export function WorkerStatusBadge({ status }: { status: string }) {
  const variant = status === 'active' ? 'secondary' : status === 'error' ? 'destructive' : 'outline';
  const label = status === 'active' ? 'Active' : status === 'error' ? 'Error' : status === 'building' ? 'Building' : status === 'deploying' ? 'Deploying' : status;
  return <Badge variant={variant as any}>{label}</Badge>;
}

export function workerUrl(w: Pick<WorkerRow, 'public_hostname'>): string {
  return w.public_hostname ? `${w.public_hostname}.genofx.tech` : 'Not deployed yet';
}

export function workerFullUrl(w: Pick<WorkerRow, 'public_hostname'>): string | null {
  return w.public_hostname ? `https://${w.public_hostname}.genofx.tech` : null;
}

export function repoLabel(w: WorkerRow): string {
  if (!w.git_url) return 'Inline code';
  const path = w.git_url.replace(/^https:\/\/(github|gitlab)\.com\//, '').replace(/\.git$/, '');
  return `${path}@${w.branch || 'main'}${w.root_dir ? ` · ${w.root_dir}` : ''}`;
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}
