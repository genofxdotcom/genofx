import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import CONFIG from '@/config/env';
import { Button } from '@/components/ui/button';

/**
 * MCP consent (OAuth 2.1 authorization code with PKCE). An MCP client sends the user here with its client_id,
 * redirect_uri, code_challenge and state. Allow returns the user to the client with a one-time code; Deny returns
 * an access_denied error. The client then exchanges the code at api.genofx.com/api/oauth/token.
 */
export default function McpAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const clientId = params.get('client_id') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const challenge = params.get('code_challenge') || '';
  const method = params.get('code_challenge_method') || '';
  const state = params.get('state') || '';
  const [clientName, setClientName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = () => localStorage.getItem('genofx:token');

  useEffect(() => {
    if (!token()) {
      navigate(`/auth/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
      return;
    }
    if (!clientId) { setError('This sign-in link is missing its client. Start the sign-in again from your MCP client.'); return; }
    fetch(`${CONFIG.API_BASE}/api/oauth/client/${encodeURIComponent(clientId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setClientName(d.client_name))
      .catch(() => setError('This client is not registered with GenofX. Check the MCP configuration.'));
  }, [clientId, location.pathname, location.search, navigate]);

  const allow = async () => {
    setBusy(true); setError(null);
    const r = await fetch(`${CONFIG.API_BASE}/api/oauth/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
      body: JSON.stringify({ client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: method, state }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.redirect_to) { setBusy(false); setError(d.error_description || 'The sign-in could not be completed.'); return; }
    window.location.assign(d.redirect_to);
  };

  const deny = () => {
    try {
      const u = new URL(redirectUri);
      u.searchParams.set('error', 'access_denied');
      if (state) u.searchParams.set('state', state);
      window.location.assign(u.toString());
    } catch { setError('Denied. You can close this tab.'); }
  };

  const ready = clientName && redirectUri && challenge && method === 'S256';
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 p-8">
      <div>
        <h1 className="text-xl font-semibold">Connect an MCP client</h1>
        <p className="mt-2 text-sm text-muted-foreground">An AI client is asking to use your GenofX account.</p>
      </div>
      {ready && (
        <div className="flex flex-col gap-4">
          <p className="text-sm"><span className="text-muted-foreground">Client</span> <span className="font-medium">{clientName}</span></p>
          <p className="text-sm text-muted-foreground">Allowing gives this client a token that can manage your GenofX services through the MCP tools. You can revoke it in Settings.</p>
          <div className="flex gap-3">
            <Button onClick={allow} disabled={busy}>Allow</Button>
            <Button variant="outline" onClick={deny} disabled={busy}>Deny</Button>
          </div>
        </div>
      )}
      {!ready && !error && <p className="text-sm text-muted-foreground">Loading the request…</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
