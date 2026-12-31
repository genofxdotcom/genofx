/**
 * GenofX Hosting Edge — wraps *.genofx.app so visitors ALWAYS see a branded GenofX error page with
 * the correct status when a hosted app is missing, down, crashed, or wrong-ported — never
 * Cloudflare's default page and never a bare "no available server".
 *
 * Success path is a transparent pass-through: the app's own response (200, 302, its own 404/500 …)
 * is streamed back untouched. We only replace PLATFORM failures:
 *   - origin unreachable / connection reset / timeout         → 521 (app not running)
 *   - the edge/origin returns 502/503/504/52x                 → branded page with that code
 *   - a 5xx whose body is empty or the proxy's own plain text  → branded page (not the raw text)
 * An app's OWN html/json error (a real page/JSON with content) passes through. The worker itself can
 * never throw to Cloudflare: any internal error still yields a branded 502.
 */
import { errorPage, wantsHtml } from '../shared/errorPages';

// Plain-text bodies Traefik/Coolify emits when no app is serving (NOT an app's own error page).
const PROXY_BODY = /^\s*(no available server|bad gateway|gateway timed? ?out|service (temporarily )?unavailable|404 page not found|backend not found|no healthy upstream)\s*$/i;
const PLATFORM_STATUS = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

// Cloudflare's OWN default error page (the one we must never show). When a hosted app's origin is
// down, our fetch() subrequest can loop back through Cloudflare's proxy and come back as CF's 502/5xx
// HTML template — a long text/html doc that would otherwise pass the "app's own error" heuristic.
// These markers appear only in Cloudflare's generated error pages, never in a real app response.
const CF_ERROR_PAGE = /cf-error-details|cf-wrapper|cloudflare\.com\/5xx-error-landing|window\._cf_|data-translate=|__cf_chl|cf-error-title|Ray ID:|<title>[^<]*\b(5\d\d)\b[^<]*(bad gateway|gateway time-?out|service unavailable|web server)/i;

export default {
  async fetch(request: Request): Promise<Response> {
    const browser = wantsHtml(request);
    try {
      let res: Response;
      try {
        // Cap below Cloudflare's own ~30s limit so WE answer first (a timed-out Worker shows CF's page).
        res = await fetch(request, { signal: AbortSignal.timeout(25_000) } as RequestInit);
      } catch (e: any) {
        // Origin unreachable / reset / timeout — the app isn't running.
        const timedOut = /timeout|abort|timed out/i.test(String((e && (e.name || e.message)) || ''));
        return browser ? errorPage('apps', timedOut ? 522 : 521) : json(timedOut ? 522 : 521, timedOut ? 'Origin timed out' : 'Origin unreachable');
      }

      // Not a platform failure → pass the app's response through unchanged.
      if (!PLATFORM_STATUS.has(res.status)) return res;

      // It IS a 5xx from the edge/proxy. Decide whether it's the APP's own error page or a platform one.
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      let bodyText = '';
      try { bodyText = (await res.clone().text()).trim(); } catch { bodyText = ''; }

      // The app served its own real error page/JSON (non-trivial body, not the proxy's canned text)?
      // Keep it. Otherwise (empty body, the proxy's "no available server" text, OR Cloudflare's own
      // error-page HTML that looped back to us) → brand it.
      const isCloudflarePage = CF_ERROR_PAGE.test(bodyText);
      const isAppOwn = !isCloudflarePage
        && bodyText.length > 0
        && !PROXY_BODY.test(bodyText)
        && (ct.includes('text/html') || ct.includes('application/json'))
        && bodyText.length > 40; // a real page, not a one-line proxy message dressed as html
      if (isAppOwn) return res;

      if (browser) return errorPage('apps', res.status, { 'Retry-After': '30' });
      return json(res.status, 'The app is not responding');
    } catch {
      // The worker itself failed — still never show Cloudflare's default page.
      return browser ? errorPage('apps', 502) : json(502, 'Bad gateway');
    }
  },
};

function json(status: number, error: string): Response {
  return new Response(JSON.stringify({ error, status }), {
    status: status >= 400 && status < 600 ? status : 502,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
