/**
 * MCPSettings — connect an AI client (Claude, Cursor, etc.) to GenofX via the GenofX MCP.
 * Shows the endpoint, the user's token, a ready-to-paste client config, and the available
 * tools (fetched from GET /api/mcp). Full product access; billing/account are excluded.
 */
import { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { AiBrain01Icon as Brain, Copy01Icon as Copy, CheckmarkCircle02Icon as Check, ViewIcon as Eye, ViewOffIcon as EyeOff } from '@hugeicons/core-free-icons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { toast } from 'sonner';

const ENDPOINT = (import.meta.env.VITE_API_URL || 'https://api.genofx.com') + '/api/mcp';

export function MCPSettings() {
  const authFetch = useAuthFetch();
  const [tools, setTools] = useState<{ name: string; description: string }[]>([]);
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const token = (typeof localStorage !== 'undefined' && localStorage.getItem('genofx:token')) || '';

  useEffect(() => {
    authFetch('/api/mcp').then(r => r.ok ? r.json() : { tools: [] }).then(d => setTools(d.tools || [])).catch(() => {});
  }, [authFetch]);

  const copy = (label: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(label); toast.success(`${label} copied`); setTimeout(() => setCopied(null), 1500);
    });
  };

  const clientConfig = JSON.stringify({
    mcpServers: {
      genofx: {
        url: ENDPOINT,
        headers: { Authorization: `Bearer ${token ? '<YOUR_GENOFX_TOKEN>' : '<YOUR_GENOFX_TOKEN>'}` },
      },
    },
  }, null, 2);

  const maskedToken = token ? token.slice(0, 8) + '••••••••••••' + token.slice(-4) : '(sign in to see your token)';

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center">
          <HugeiconsIcon icon={Brain} className="h-5 w-5 text-foreground/80" />
        </div>
        <div>
          <h3 className="text-base font-semibold">GenofX MCP</h3>
          <p className="text-xs text-muted-foreground">Connect Claude, Cursor or any MCP client to control your GenofX resources — functions, pages, database, storage, email, hosting, jobs, secrets. Billing & account are intentionally excluded.</p>
        </div>
      </div>

      {/* Endpoint */}
      <Field label="Endpoint" onCopy={() => copy('Endpoint', ENDPOINT)} copied={copied === 'Endpoint'}>
        <code className="text-xs font-mono break-all">{ENDPOINT}</code>
      </Field>

      {/* Token */}
      <Field label="Auth token (Bearer)" onCopy={() => token && copy('Token', token)} copied={copied === 'Token'}>
        <div className="flex items-center gap-2">
          <code className="text-xs font-mono break-all flex-1">{showToken ? (token || '(sign in)') : maskedToken}</code>
          <button onClick={() => setShowToken(v => !v)} className="text-muted-foreground hover:text-foreground shrink-0">
            <HugeiconsIcon icon={showToken ? EyeOff : Eye} className="h-3.5 w-3.5" />
          </button>
        </div>
      </Field>
      <p className="text-[11px] text-muted-foreground/70 -mt-3">Send it as <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>. Treat it like a password.</p>

      {/* Client config */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Client config (mcp.json)</label>
          <button onClick={() => copy('Config', clientConfig)} className="inline-flex items-center gap-1 text-[11px] text-foreground/80 hover:underline">
            <HugeiconsIcon icon={copied === 'Config' ? Check : Copy} className="h-3 w-3" /> {copied === 'Config' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="text-[11px] font-mono bg-muted/30 border border-border/40 rounded-xl p-3 overflow-x-auto leading-relaxed">{clientConfig}</pre>
      </div>

      {/* Tools */}
      <div>
        <label className="text-xs font-medium text-muted-foreground">Available tools ({tools.length})</label>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
          {tools.map(t => (
            <div key={t.name} className="rounded-lg border border-border/30 bg-card/20 px-2.5 py-1.5">
              <div className="text-[11px] font-mono text-foreground/80">{t.name}</div>
              <div className="text-[10px] text-muted-foreground leading-snug">{t.description}</div>
            </div>
          ))}
          {tools.length === 0 && <div className="text-[11px] text-muted-foreground">Sign in to load the tool list.</div>}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children, onCopy, copied }: { label: string; children: React.ReactNode; onCopy: () => void; copied: boolean }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-medium text-muted-foreground">{label}</label>
        <button onClick={onCopy} className="inline-flex items-center gap-1 text-[11px] text-foreground/80 hover:underline">
          <HugeiconsIcon icon={copied ? Check : Copy} className="h-3 w-3" /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="rounded-xl border border-border/40 bg-muted/20 px-3 py-2.5">{children}</div>
    </div>
  );
}
