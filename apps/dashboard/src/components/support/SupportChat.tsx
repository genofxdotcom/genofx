/**
 * Support inbox for signed-in users on the dashboard: ticket history, the thread of each ticket, new messages.
 * Built on PostHog's Support JavaScript API (posthog.conversations). The SDK can reply only to the current
 * conversation, so older tickets show their history and offer "Send as new message" (newTicket = true).
 *
 * Accessibility: labelled controls, visible focus rings, 44px touch targets, Escape closes, reduced motion respected.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { MessageCircle, X, Send, ChevronLeft, Plus, Inbox } from 'lucide-react';
import { posthog } from '@/lib/posthog';

type Ticket = { id: string; status: string; last_message?: string; last_message_at?: string; message_count: number; created_at: string; unread_count?: number };
type Msg = { id: string; content: string; author_type: 'customer' | 'support' | 'AI'; author_name?: string; created_at: string; is_private?: boolean };
type View = { kind: 'list' } | { kind: 'thread'; ticketId: string } | { kind: 'new' };

const conv = () => (posthog as any).conversations as any;

function currentUser(): { name?: string; email?: string } {
  try {
    const u = JSON.parse(localStorage.getItem('genofx:user') || 'null');
    return { name: u?.full_name || u?.name || u?.username, email: u?.email };
  } catch { return {}; }
}

const STATUS: Record<string, { label: string; dot: string }> = {
  new: { label: 'New', dot: 'bg-info' },
  open: { label: 'Open', dot: 'bg-info' },
  pending: { label: 'Waiting on you', dot: 'bg-warning' },
  on_hold: { label: 'On hold', dot: 'bg-muted-foreground' },
  resolved: { label: 'Resolved', dot: 'bg-success' },
};

function when(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso); const now = Date.now(); const diff = now - d.getTime();
  if (diff < 86400000) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function SupportChat() {
  const reduce = useReducedMotion();
  const [signedIn, setSignedIn] = useState(() => !!localStorage.getItem('genofx:token'));
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const sync = () => setSignedIn(!!localStorage.getItem('genofx:token'));
    const t = setInterval(sync, 3000);
    window.addEventListener('storage', sync);
    return () => { clearInterval(t); window.removeEventListener('storage', sync); };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const t = setInterval(() => {
      const ok = !!conv()?.isAvailable?.();
      if (ok) {
        // The Support module starts with PostHog's widget enabled. Its own launcher is hidden in CSS; the API stays.
        setAvailable(true); clearInterval(t);
      }
    }, 500);
    return () => clearInterval(t);
  }, [signedIn]);

  const loadTickets = useCallback(async () => {
    try {
      const r = await conv()?.getTickets?.({ limit: 50 });
      if (!r) return;
      setTickets(r.results || []);
      setUnread((r.results || []).reduce((n: number, t: Ticket) => n + (t.unread_count || 0), 0));
      setLoadError(null);
    } catch (e: any) { setLoadError(e?.message || 'Could not load your tickets.'); setTickets((t) => t ?? []); }
  }, []);

  const loadThread = useCallback(async (ticketId: string) => {
    try {
      const r = await conv()?.getMessages?.(ticketId);
      if (!r) return;
      setMessages((r.messages || []).filter((m: Msg) => !m.is_private));
      setCurrentId(conv()?.getCurrentTicketId?.() ?? null);
      setLoadError(null);
      conv()?.markAsRead?.(ticketId).catch(() => {});
    } catch (e: any) { setLoadError(e?.message || 'Could not load this conversation.'); setMessages((m) => m ?? []); }
  }, []);

  // keep the list fresh; the open thread refreshes faster
  useEffect(() => {
    if (!available) return;
    loadTickets();
    const t = setInterval(loadTickets, open ? 15000 : 60000);
    return () => clearInterval(t);
  }, [available, open, loadTickets]);

  useEffect(() => {
    if (!available || !open || view.kind !== 'thread') return;
    loadThread(view.ticketId);
    const t = setInterval(() => loadThread(view.ticketId), 8000);
    return () => clearInterval(t);
  }, [available, open, view, loadThread]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [messages, reduce]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (view.kind !== 'list') { setView({ kind: 'list' }); setMessages(null); setError(null); return; }
      setOpen(false); launcherRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, view]);

  const send = async (asNew: boolean) => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true); setError(null);
    try {
      const res = await conv()?.sendMessage?.(text, currentUser(), asNew);
      if (!res) throw new Error('Support is not available right now.');
      setDraft('');
      await loadTickets();
      setView({ kind: 'thread', ticketId: res.ticket_id });
      await loadThread(res.ticket_id);
    } catch (e: any) {
      setError(e?.message?.includes('Too many') ? 'Too many messages. Wait a moment and try again.' : (e?.message || 'Your message did not send. Try again.'));
    } finally { setSending(false); }
  };

  if (!signedIn || !available) return null;

  const ticketFor = (id: string) => (tickets || []).find((t) => t.id === id);
  const activeTicket = view.kind === 'thread' ? ticketFor(view.ticketId) : undefined;
  const canReplyHere = view.kind === 'thread' && currentId === (view as any).ticketId;

  const motionProps: Record<string, any> = reduce
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, y: 12, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 8, scale: 0.98 }, transition: { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] } };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section key="panel" role="dialog" aria-label="Support inbox" {...motionProps}
            className="fixed bottom-24 right-5 z-[60] flex h-[min(640px,calc(100vh-7rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
            <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
              {view.kind !== 'list' ? (
                <button type="button" onClick={() => { setView({ kind: 'list' }); setMessages(null); setError(null); }} aria-label="Back to tickets"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-foreground/80" aria-hidden><Inbox className="h-4 w-4" /></span>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold">
                  {view.kind === 'list' ? 'Support' : view.kind === 'new' ? 'New message' : (activeTicket ? `Ticket #${activeTicket.id.slice(0, 6)}` : 'Conversation')}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {view.kind === 'list' ? 'Your conversations with the GenofX team' : view.kind === 'new' ? 'We usually reply within a day' : (activeTicket ? (STATUS[activeTicket.status]?.label ?? activeTicket.status) : '')}
                </p>
              </div>
              {view.kind === 'list' && (
                <button type="button" onClick={() => { setView({ kind: 'new' }); setError(null); }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Plus className="h-4 w-4" aria-hidden /> New
                </button>
              )}
              <button type="button" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} aria-label="Close support"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </header>

            {loadError && <p role="alert" className="border-b border-border bg-destructive/10 px-4 py-2 text-xs text-destructive">{loadError}</p>}

            {view.kind === 'list' && (
              <div className="flex-1 overflow-y-auto" aria-live="polite">
                {tickets === null ? (
                  <div className="space-y-2 p-3" aria-label="Loading tickets">
                    {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />)}
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground" aria-hidden><MessageCircle className="h-5 w-5" /></span>
                    <p className="text-sm font-medium">No conversations yet</p>
                    <p className="text-xs text-muted-foreground">Ask about hosting, functions, billing, or anything else. Your account details go with the message.</p>
                    <button type="button" onClick={() => setView({ kind: 'new' })} className="mt-1 h-11 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Start a conversation</button>
                  </div>
                ) : (
                  <ul className="divide-y divide-border">
                    {tickets.map((t) => (
                      <li key={t.id}>
                        <button type="button" onClick={() => { setMessages(null); setView({ kind: 'thread', ticketId: t.id }); }}
                          className="flex w-full min-h-[64px] items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS[t.status]?.dot ?? 'bg-muted-foreground'}`} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className={`truncate text-sm ${t.unread_count ? 'font-semibold' : 'font-medium'}`}>{STATUS[t.status]?.label ?? t.status} · #{t.id.slice(0, 6)}</span>
                              <span className="shrink-0 text-xs text-muted-foreground">{when(t.last_message_at || t.created_at)}</span>
                            </span>
                            <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground">{t.last_message || 'No messages yet'}</span>
                          </span>
                          {!!t.unread_count && <span className="mt-0.5 flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-white" aria-label={`${t.unread_count} unread`}>{t.unread_count}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {view.kind === 'thread' && (
              <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
                {messages === null ? (
                  <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-12 w-3/4 animate-pulse rounded-xl bg-muted" />)}</div>
                ) : messages.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground">No messages in this conversation yet.</p>
                ) : messages.map((m) => {
                  const mine = m.author_type === 'customer';
                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      {!mine && <span className="mb-1 text-xs text-muted-foreground">{m.author_name || 'GenofX support'}</span>}
                      <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-relaxed ${mine ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
                        {m.content}
                      </div>
                      <time className="mt-1 text-xs text-muted-foreground" dateTime={m.created_at}>{when(m.created_at)}</time>
                    </div>
                  );
                })}
              </div>
            )}

            {view.kind === 'new' && (
              <div className="flex-1 space-y-2 overflow-y-auto p-4">
                <p className="text-sm text-muted-foreground">Tell us what you need. Your account and the page you are on are shared with the team.</p>
              </div>
            )}

            {error && <p role="alert" className="px-4 pb-1 text-xs text-destructive">{error}</p>}

            {view.kind === 'thread' && !canReplyHere && messages !== null && (
              <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/40 px-4 py-2">
                <p className="text-xs text-muted-foreground">Replies here start a new message.</p>
                <button type="button" onClick={() => send(true)} disabled={!draft.trim() || sending}
                  className="h-11 shrink-0 rounded-lg px-3 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Send as new message</button>
              </div>
            )}

            {(view.kind === 'new' || view.kind === 'thread') && (
              <form onSubmit={(e) => { e.preventDefault(); send(view.kind === 'new' || !canReplyHere); }} className="flex items-end gap-2 border-t border-border p-3">
                <label htmlFor="support-draft" className="sr-only">{view.kind === 'new' ? 'Your message' : 'Reply'}</label>
                <textarea id="support-draft" value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={4000}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(view.kind === 'new' || !canReplyHere); } }}
                  placeholder={view.kind === 'new' ? 'Describe what you need. Enter sends.' : 'Reply. Enter sends, Shift+Enter adds a line.'}
                  className="min-h-[44px] flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <button type="submit" disabled={!draft.trim() || sending} aria-label="Send"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Send className="h-4 w-4" aria-hidden />
                </button>
              </form>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button ref={launcherRef} type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close support' : 'Open support'} aria-expanded={open}
        whileHover={reduce ? undefined : { scale: 1.04 }} whileTap={reduce ? undefined : { scale: 0.96 }} transition={{ duration: 0.15 }}
        className="fixed bottom-5 right-5 z-[60] flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
        <MessageCircle className="h-5 w-5" aria-hidden />
        {unread > 0 && !open && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-background px-1 text-xs font-semibold text-foreground ring-1 ring-border" aria-label={`${unread} unread`}>{unread}</span>
        )}
      </motion.button>
    </>
  );
}
