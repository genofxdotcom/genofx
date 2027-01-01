import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import CONFIG from '@/config/env';
import { Button } from '@/components/ui/button';

/**
 * Approve a CLI sign-in. The terminal shows a code (`genofx auth login`); the user types it here, checks it, and
 * approves. The CLI then receives a long-lived token. Nothing is approved without the signed-in user's click.
 */
type Info = { client_name: string; status: string; expired: boolean };

export default function CliDeviceAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [code, setCode] = useState((params.get('code') || '').toUpperCase());
  const [info, setInfo] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = () => localStorage.getItem('genofx:token');

  useEffect(() => {
    if (!token()) {
      navigate(`/auth/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  const lookup = async (c: string) => {
    setError(null); setInfo(null);
    if (c.replace(/[^A-Z0-9]/g, '').length < 8) return;
    const r = await fetch(`${CONFIG.API_BASE}/api/cli-auth/code?user_code=${encodeURIComponent(c)}`, { headers: { Authorization: `Bearer ${token()}` } });
    if (!r.ok) { setError('That code is unknown or has expired. Run genofx auth login again in your terminal.'); return; }
    const d = await r.json();
    if (d.expired) { setError('That code has expired. Run genofx auth login again.'); return; }
    if (d.status !== 'pending') { setError('That code was already answered.'); return; }
    setInfo(d);
  };

  useEffect(() => { if (code) lookup(code); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const answer = async (action: 'approve' | 'deny') => {
    setBusy(true); setError(null);
    const r = await fetch(`${CONFIG.API_BASE}/api/cli-auth/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
      body: JSON.stringify({ user_code: code }),
    });
    setBusy(false);
    if (!r.ok) { setError((await r.json().catch(() => ({}))).error || 'Something went wrong. Try again.'); return; }
    setDone(action === 'approve' ? `Approved. ${info?.client_name ?? 'The CLI'} is signed in. You can close this tab.` : 'Denied. You can close this tab.');
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">Sign in to the CLI</h1>
        <p className="mt-2 text-sm text-muted-foreground">Check that the code matches the one in your terminal, then approve.</p>
      </div>

      {done ? (
        <p className="rounded-md border border-border p-4 text-sm">{done}</p>
      ) : !info ? (
        <form onSubmit={(e) => { e.preventDefault(); lookup(code); }} className="flex flex-col gap-3">
          <label htmlFor="code" className="text-sm text-muted-foreground">Code from your terminal</label>
          <input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-EFGH"
            autoComplete="off" className="rounded-md border border-border bg-background px-3 py-2 font-mono text-lg tracking-widest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <Button type="submit">Continue</Button>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            <span className="text-muted-foreground">Client</span> <span className="font-medium">{info.client_name}</span>
          </p>
          <p className="font-mono text-lg tracking-widest">{code}</p>
          <p className="text-sm text-muted-foreground">Approving gives this client a token for your account. Revoke it any time in Settings.</p>
          <div className="flex gap-3">
            <Button onClick={() => answer('approve')} disabled={busy}>Approve</Button>
            <Button variant="outline" onClick={() => answer('deny')} disabled={busy}>Deny</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
