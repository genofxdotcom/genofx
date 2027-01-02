/**
 * Support for signed-in users: the launcher, the inbox of tickets, each ticket's thread, and new tickets.
 *
 * Built on PostHog's Support JavaScript API (posthog.conversations), the same backend as the support inbox in PostHog.
 * Every message carries the signed-in user's name and email as traits, so the ticket in PostHog shows who wrote it.
 * The SDK replies only to the current conversation; older tickets reply with newTicket = true.
 *
 * Accessibility: labelled controls, visible focus rings, 44px targets, Escape closes, reduced motion respected.
 */
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { MessageCircle, X, Send, ChevronLeft, Plus } from 'lucide-react';
import { posthog } from '@/lib/posthog';

type TicketRow = {
  id: string; status: string; last_message?: string; last_message_at?: string;
  message_count?: number; unread_count?: number; created_at?: string;
};
type Msg = { id: string; content: string; author_type: 'customer' | 'AI' | 'human'; author_name?: string; created_at: string; is_private?: boolean };
type View = { kind: 'list' } | { kind: 'thread'; ticketId: string } | { kind: 'new' };

const conv = () => (posthog as any).conversations as any;

/** The signed-in person: the name and email PostHog shows on their tickets. */
function who(): { name?: string; email?: string } {
  try {
    const u = JSON.parse(localStorage.getItem('genofx:user') || 'null');
    return { name: u?.full_name || u?.name || u?.username || undefined, email: u?.email || undefined };
  } catch { return {}; }
}
const initials = (name?: string, email?: string) => {
  const s = (name || email || '?').trim();
  const parts = s.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
};

const STATUS: Record<string, { label: string; dot: string }> = {
  new: { label: 'New', dot: 'bg-sky-500' },
  open: { label: 'Open', dot: 'bg-sky-500' },
  pending: { label: 'Waiting on you', dot: 'bg-amber-500' },
  on_hold: { label: 'On hold', dot: 'bg-muted-foreground' },
  resolved: { label: 'Resolved', dot: 'bg-emerald-500' },
};

function when(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Date.now() - d.getTime() < 86400000) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function SupportChat() {
  const reduce = useReducedMotion();
  const [signedIn, setSignedIn] = useState(() => !!localStorage.getItem('genofx:token'));
  const [ready, setReady] = useState<'starting' | 'ready' | 'unavailable'>('starting');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: 'list' });
  const [tickets, setTickets] = useState<TicketRow[] | null>(null);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [draft, setDraft] = useState('');
  const [subject, setSubject] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const me = useMemo(who, [signedIn]);

  // sign-in state follows the token (login and logout happen in other tabs too)
  useEffect(() => {
    const sync = () => setSignedIn(!!localStorage.getItem('genofx:token'));
    const t = setInterval(sync, 3000);
    window.addEventListener('storage', sync);
    return () => { clearInterval(t); window.removeEventListener('storage', sync); };
  }, []);

  // PostHog starts asynchronously: wait for the SDK, then say so if it never comes up
  useEffect(() => {
    if (!signedIn) return;
    let tries = 0;
    const t = setInterval(() => {
      tries += 1;
      if (conv()?.isAvailable?.()) { setReady('ready'); clearInterval(t); }
      else if (tries > 40) { setReady('unavailable'); clearInterval(t); }
    }, 500);
    return () => clearInterval(t);
  }, [signedIn]);

  const loadTickets = useCallback(async () => {
    try {
      const r = await conv()?.getTickets?.({ limit: 50 });
      if (!r) return;
      setTickets((r.results || []) as TicketRow[]);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Could not load your tickets.');
      setTickets((t) => t ?? []);
    }
  }, []);

  const loadThread = useCallback(async (ticketId: string) => {
    try {
      const r = await conv()?.getMessages?.(ticketId);
      if (!r) return;
      setMessages(((r.messages || []) as Msg[]).filter((m) => !m.is_private));
      conv()?.markAsRead?.(ticketId).catch(() => {});
    } catch (e: any) {
      setError(e?.message || 'Could not load this conversation.');
    }
  }, []);

  // the inbox and the open thread refresh while the panel is open
  useEffect(() => {
    if (!open || ready !== 'ready') return;
    loadTickets();
    const t = setInterval(loadTickets, 15000);
    return () => clearInterval(t);
  }, [open, ready, loadTickets]);

  useEffect(() => {
    if (!open || ready !== 'ready' || view.kind !== 'thread') return;
    setMessages(null);
    loadThread(view.ticketId);
    const t = setInterval(() => loadThread(view.ticketId), 8000);
    return () => clearInterval(t);
  }, [open, ready, view, loadThread]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); launcherRef.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const unread = (tickets || []).reduce((n, t) => n + (t.unread_count || 0), 0);
  const traits = () => ({ name: me.name, email: me.email });

  const sendInThread = async () => {
    if (view.kind !== 'thread' || !draft.trim() || sending) return;
    const text = draft.trim();
    setSending(true); setError(null);
    try {
      const sameTicket = conv()?.getCurrentTicketId?.() === view.ticketId;
      const res = await conv()?.sendMessage?.(text, traits(), !sameTicket);
      if (!res) throw new Error('Support is not available right now.');
      setDraft('');
      if (!sameTicket) setView({ kind: 'thread', ticketId: res.ticket_id });
      await loadThread(res.ticket_id);
      loadTickets();
    } catch (e: any) {
      setError(e?.message || 'Your message was not sent. Try again.');
    } finally { setSending(false); }
  };

  const startTicket = async () => {
    const body = draft.trim();
    const title = subject.trim();
    if (!body || sending) return;
    setSending(true); setError(null);
    try {
      const text = title ? `${title}\n\n${body}` : body;
      const res = await conv()?.sendMessage?.(text, traits(), true);
      if (!res) throw new Error('Support is not available right now.');
      setDraft(''); setSubject('');
      setView({ kind: 'thread', ticketId: res.ticket_id });
      loadTickets();
    } catch (e: any) {
      setError(e?.message || 'The ticket was not created. Try again.');
    } finally { setSending(false); }
  };

  const activeTicket = view.kind === 'thread' ? (tickets || []).find((t) => t.id === view.ticketId) : undefined;
  const motionProps: Record<string, any> = reduce
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, y: 12, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 8, scale: 0.98 }, transition: { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] } };

  if (!signedIn) return null;

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section key="panel" role="dialog" aria-label="Support" {...motionProps}
            className="fixed bottom-24 right-5 z-[60] flex h-[min(640px,calc(100vh-7rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl shadow-black/20">
            <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-3">
              {view.kind !== 'list' ? (
                <button type="button" onClick={() => { setView({ kind: 'list' }); setMessages(null); setError(null); }} aria-label="Back to tickets"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-semibold text-white" style={{ background: 'hsl(var(--brand))' }} aria-hidden>{initials(me.name, me.email)}</span>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-sm font-semibold">
                  {view.kind === 'list' ? 'Support' : view.kind === 'new' ? 'New ticket' : activeTicket ? `Ticket ${activeTicket.id.slice(0, 8)}` : 'Conversation'}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {view.kind === 'list' ? `Signed in as ${me.name || me.email || 'you'}` : view.kind === 'new' ? 'We usually reply within a day' : activeTicket ? STATUS[activeTicket.status]?.label || activeTicket.status : ''}
                </p>
              </div>
              {view.kind === 'list' && (
                <button type="button" onClick={() => { setView({ kind: 'new' }); setError(null); }}
                  className="flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: 'hsl(var(--brand))' }}>
                  <Plus className="h-3.5 w-3.5" aria-hidden /> New
                </button>
              )}
              <button type="button" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} aria-label="Close support"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </header>

            {ready === 'starting' && <p className="p-6 text-sm text-muted-foreground">Connecting to support…</p>}
            {ready === 'unavailable' && <p className="p-6 text-sm text-muted-foreground">Support is not reachable right now. Reload the page in a moment, or email hello@genofx.com.</p>}

            {ready === 'ready' && view.kind === 'list' && (
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                {tickets === null ? <p className="p-3 text-sm text-muted-foreground">Loading your tickets…</p>
                  : tickets.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                      <MessageCircle className="h-6 w-6 text-muted-foreground" aria-hidden />
                      <p className="text-sm font-medium">No tickets yet</p>
                      <p className="text-xs text-muted-foreground">Tell us what you need. We reply in this panel and by email.</p>
                      <button type="button" onClick={() => setView({ kind: 'new' })} className="mt-2 h-10 rounded-xl px-4 text-sm font-medium text-white" style={{ background: 'hsl(var(--brand))' }}>New ticket</button>
                    </div>
                  ) : (
                    <ul className="space-y-1.5" aria-label="Your tickets">
                      {tickets.map((t) => (
                        <li key={t.id}>
                          <button type="button" onClick={() => { setView({ kind: 'thread', ticketId: t.id }); setError(null); }}
                            className="flex w-full items-start gap-3 rounded-xl border border-transparent bg-muted/40 px-3 py-3 text-left transition-colors hover:border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            <span className={`mt-1.5 block h-2 w-2 shrink-0 rounded-full ${STATUS[t.status]?.dot || 'bg-muted-foreground'}`} aria-hidden />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-medium">Ticket {t.id.slice(0, 8)}</span>
                                <span className="shrink-0 text-[11px] text-muted-foreground">{when(t.last_message_at || t.created_at)}</span>
                              </span>
                              <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{t.last_message || STATUS[t.status]?.label || 'Conversation'}</span>
                            </span>
                            {!!t.unread_count && <span className="shrink-0 rounded-full px-1.5 text-[10px] font-semibold text-white" style={{ background: 'hsl(var(--brand))' }}>{t.unread_count}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            )}

            {ready === 'ready' && view.kind === 'thread' && (
              <>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
                  {messages === null ? <p className="text-sm text-muted-foreground">Loading the conversation…</p>
                    : messages.map((m) => {
                      const mine = m.author_type === 'customer';
                      return (
                        <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                          <span className="mb-1 text-[11px] text-muted-foreground">{mine ? (me.name || 'You') : (m.author_name || 'GenofX team')} · {when(m.created_at)}</span>
                          <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${mine ? 'rounded-br-md text-white' : 'rounded-bl-md bg-muted text-foreground'}`}
                            style={mine ? { background: 'hsl(var(--brand))' } : undefined}>
                            {m.content}
                          </div>
                        </div>
                      );
                    })}
                </div>
                <form onSubmit={(e) => { e.preventDefault(); sendInThread(); }} className="flex shrink-0 items-end gap-2 border-t border-border p-3">
                  <label htmlFor="support-reply" className="sr-only">Reply</label>
                  <textarea id="support-reply" value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} placeholder="Write a reply…"
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendInThread(); } }}
                    className="min-h-11 flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                  <button type="submit" disabled={sending || !draft.trim()} aria-label="Send reply"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: 'hsl(var(--brand))' }}>
                    <Send className="h-4 w-4" aria-hidden />
                  </button>
                </form>
              </>
            )}

            {ready === 'ready' && view.kind === 'new' && (
              <form onSubmit={(e) => { e.preventDefault(); startTicket(); }} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="support-subject">Subject (optional)</label>
                <input id="support-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="What is this about?"
                  className="h-11 rounded-xl border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <label className="text-xs font-medium text-muted-foreground" htmlFor="support-body">Message</label>
                <textarea id="support-body" value={draft} onChange={(e) => setDraft(e.target.value)} rows={7} placeholder="Describe what happened and what you expected."
                  className="min-h-40 resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <button type="submit" disabled={sending || !draft.trim()} className="h-11 rounded-xl text-sm font-medium text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: 'hsl(var(--brand))' }}>
                  {sending ? 'Sending…' : 'Send ticket'}
                </button>
                <p className="text-[11px] text-muted-foreground">Sent as {me.name || 'you'}{me.email ? ` (${me.email})` : ''}. Replies come here and by email.</p>
              </form>
            )}

            {error && <p role="alert" className="shrink-0 border-t border-border px-4 py-2 text-xs text-red-500">{error}</p>}
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button ref={launcherRef} type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close support' : 'Open support'} aria-expanded={open}
        whileHover={reduce ? undefined : { scale: 1.04 }} whileTap={reduce ? undefined : { scale: 0.96 }}
        className="fixed bottom-5 right-5 z-[60] flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg shadow-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        style={{ background: 'hsl(var(--brand))' }}>
        {open ? <X className="h-5 w-5" aria-hidden /> : <MessageCircle className="h-5 w-5" aria-hidden />}
        {!open && unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread}</span>}
      </motion.button>
    </>
  );
}
