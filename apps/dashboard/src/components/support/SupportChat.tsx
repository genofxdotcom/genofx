/**
 * Support centre for signed-in users, in the Clay design from clay-support-widget.html (the root of the repository).
 *
 * Data: PostHog's Support API (posthog.conversations), the same backend as the support inbox in PostHog. Every message
 * carries the signed-in user's name and email as traits, so PostHog shows who wrote each ticket. Older tickets reply
 * with newTicket = true, because the SDK only replies to the current conversation.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { posthog } from '@/lib/posthog';
import './clay-support.css';

type View = 'inbox' | 'chat' | 'new';
type Status = 'Open' | 'Pending' | 'Closed';
type Msg = { id: string; from: 'user' | 'agent'; text: string; name?: string; at?: string; isPrivate?: boolean };
type Ticket = { id: string; title: string; desc: string; status: Status; time: string; unread: number; last?: string };

const conv = () => (posthog as any).conversations as any;

/** The signed-in person, as PostHog shows them on the ticket. */
function who(): { name?: string; email?: string } {
  try {
    const u = JSON.parse(localStorage.getItem('genofx:user') || 'null');
    return { name: u?.full_name || u?.name || u?.username || undefined, email: u?.email || undefined };
  } catch { return {}; }
}

/** PostHog statuses mapped onto the design's three states. */
function statusOf(s?: string): Status {
  if (s === 'resolved') return 'Closed';
  if (s === 'pending' || s === 'on_hold') return 'Pending';
  return 'Open';
}

function timeAgo(iso?: string): string {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const splitSubject = (text: string) => {
  const i = text.indexOf('\n');
  return i > 0 ? { title: text.slice(0, i).trim(), desc: text.slice(i + 1).trim() } : { title: text.trim().slice(0, 80), desc: '' };
};

export function SupportChat() {
  const [signedIn, setSignedIn] = useState(() => !!localStorage.getItem('genofx:token'));
  const [ready, setReady] = useState<'starting' | 'ready' | 'unavailable'>('starting');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('inbox');
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const me = useMemo(who, [signedIn]);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setSignedIn(!!localStorage.getItem('genofx:token'));
    const t = setInterval(sync, 3000);
    window.addEventListener('storage', sync);
    return () => { clearInterval(t); window.removeEventListener('storage', sync); };
  }, []);

  // PostHog loads asynchronously; say so if it never becomes available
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
      setError(null);
      setTickets((prev) => (r.results || []).map((t: any) => {
        const old = prev?.find((x) => x.id === t.id);
        return {
          id: t.id,
          title: old?.title || (t.last_message ? t.last_message.split('\n')[0].slice(0, 80) : 'Conversation'),
          desc: t.last_message || old?.desc || '',
          status: statusOf(t.status),
          time: timeAgo(t.last_message_at || t.created_at),
          unread: Number(t.unread_count || 0),
          last: t.last_message_at,
        } as Ticket;
      }));
    } catch (e: any) {
      setError(e?.message || 'Could not load your tickets.');
      setTickets((t) => t ?? []);
    }
  }, []);

  // each ticket's title is its first message (the subject); fetched once per ticket
  useEffect(() => {
    if (!tickets || ready !== 'ready') return;
    const need = tickets.filter((t) => !t.title || t.title === 'Conversation').slice(0, 20);
    if (!need.length) return;
    need.forEach(async (t) => {
      try {
        const r = await conv()?.getMessages?.(t.id);
        const first = (r?.messages || []).find((m: any) => !m.is_private);
        if (!first) return;
        const s = splitSubject(first.content || '');
        setTickets((prev) => (prev || []).map((x) => (x.id === t.id ? { ...x, title: s.title, desc: s.desc || x.desc } : x)));
      } catch { /* the title falls back to the last message */ }
    });
  }, [tickets, ready]);

  const loadThread = useCallback(async (id: string) => {
    try {
      const r = await conv()?.getMessages?.(id);
      if (!r) return;
      const list: Msg[] = (r.messages || []).filter((m: any) => !m.is_private).map((m: any) => ({
        id: m.id, from: m.author_type === 'customer' ? 'user' : 'agent', text: m.content, name: m.author_name, at: m.created_at, isPrivate: m.is_private,
      }));
      setMessages(list);
      conv()?.markAsRead?.(id).catch(() => {});
    } catch (e: any) {
      setError(e?.message || 'Could not load this conversation.');
    }
  }, []);

  // inbox refreshes while the panel is open; the open conversation refreshes every 8 s
  useEffect(() => {
    if (!open || ready !== 'ready') return;
    loadTickets();
    const t = setInterval(loadTickets, 15000);
    return () => clearInterval(t);
  }, [open, ready, loadTickets]);

  useEffect(() => {
    if (!open || ready !== 'ready' || view !== 'chat' || !selected) return;
    loadThread(selected);
    const t = setInterval(() => loadThread(selected), 8000);
    return () => clearInterval(t);
  }, [open, ready, view, selected, loadThread]);

  useEffect(() => {
    if (messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [messages]);

  const traits = () => ({ name: me.name, email: me.email });
  const unreadTotal = (tickets || []).reduce((n, t) => n + t.unread, 0);
  const openCount = (tickets || []).filter((t) => t.status !== 'Closed').length;
  const shown = (tickets || []).filter((t) => (t.title + ' ' + t.desc).toLowerCase().includes(search.toLowerCase()));
  const current = tickets?.find((t) => t.id === selected);

  const openTicket = (id: string) => {
    setSelected(id); setMessages([]); setView('chat'); setError(null);
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!text || !selected || busy || current?.status === 'Closed') return;
    setBusy(true); setError(null);
    try {
      const same = conv()?.getCurrentTicketId?.() === selected;
      const res = await conv()?.sendMessage?.(text, traits(), !same);
      if (!res) throw new Error('Support is not available right now.');
      setReply('');
      if (res.ticket_id !== selected) setSelected(res.ticket_id);
      await loadThread(res.ticket_id);
      loadTickets();
    } catch (e: any) {
      setError(e?.message || 'Your reply was not sent. Try again.');
    } finally { setBusy(false); }
  };

  const createTicket = async () => {
    const title = subject.trim();
    const text = body.trim();
    if (!title || !text || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await conv()?.sendMessage?.(`${title}\n\n${text}`, traits(), true);
      if (!res) throw new Error('Support is not available right now.');
      setSubject(''); setBody('');
      setTickets((prev) => [{ id: res.ticket_id, title, desc: text, status: 'Open', time: 'Just now', unread: 0 }, ...(prev || [])]);
      openTicket(res.ticket_id);
      loadTickets();
    } catch (e: any) {
      setError(e?.message || 'The ticket was not created. Try again.');
    } finally { setBusy(false); }
  };

  if (!signedIn) return null;

  const statusClass = (s: Status) => (s === 'Pending' ? 'wait' : s === 'Closed' ? 'closed' : '');
  const iconClass = (s: Status) => (s === 'Pending' ? 'yellow' : s === 'Closed' ? 'green' : '');
  const iconText = (s: Status) => (s === 'Closed' ? '✓' : s === 'Pending' ? '◷' : '✳');

  return (
    <div className="clayhelp">
      <div className="demo">
        <button className={`launcher ${open ? 'opening' : ''}`} type="button" aria-label="Open support" onClick={() => setOpen(true)}
          style={open ? { visibility: 'hidden' } : undefined}>
          {unreadTotal > 0 && <span className="notify" aria-hidden />}
          <svg viewBox="0 0 24 24" aria-hidden><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-9.5a8.5 8.5 0 1 1 17 0Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></svg>
        </button>

        <section className={`panel ${open ? 'show' : ''}`} aria-label="Support centre" aria-hidden={!open}>
          <header className="head">
            <div className="identity">
              <div className="logo">✳</div>
              <div>
                <div className="heading">Support centre</div>
                <div className="subheading">{me.name ? `Signed in as ${me.name}` : "We're here to help you out"}</div>
              </div>
            </div>
            <div className="headbuttons">
              <button className="iconbtn" type="button" onClick={() => { setOpen(false); }} title="Minimize" aria-label="Minimize">
                <svg viewBox="0 0 24 24"><path d="M5 12h14" /></svg>
              </button>
            </div>
          </header>

          <nav className="tabs">
            <button className={`tab ${view === 'inbox' ? 'active' : ''}`} type="button" onClick={() => setView('inbox')}>Inbox · <span>{openCount}</span></button>
            <button className={`tab ${view === 'chat' ? 'active' : ''}`} type="button" onClick={() => current && setView('chat')} disabled={!current}>Conversation</button>
            <button className={`tab ${view === 'new' ? 'active' : ''}`} type="button" onClick={() => setView('new')}>＋ New ticket</button>
          </nav>

          <div className="content">
            {ready === 'starting' && <p className="empty" style={{ padding: 20 }}>Connecting to support…</p>}
            {ready === 'unavailable' && <p className="empty" style={{ padding: 20 }}>Support is not reachable right now. Try again in a moment, or email hello@genofx.com.</p>}

            <div className={`view ${view === 'inbox' ? 'active' : ''}`}>
              <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="⌕  Search your conversations..." aria-label="Search conversations" />
              <div className="sectionlabel">YOUR CONVERSATIONS</div>
              <div>
                {tickets === null && ready === 'ready' && <div className="empty">Loading your conversations…</div>}
                {shown.map((t) => (
                  <button key={t.id} type="button" className={`ticket ${t.id === selected ? 'selected' : ''}`} onClick={() => openTicket(t.id)}>
                    <div className={`ticketicon ${iconClass(t.status)}`}>{iconText(t.status)}</div>
                    <div className="tickettext">
                      <div className="tickettitle">{t.title}</div>
                      <div className="ticketdesc">{t.desc}</div>
                    </div>
                    <div className="ticketmeta">
                      <div className="tickettime">{t.time}</div>
                      <span className={`status ${statusClass(t.status)}`}>{t.status}</span>
                    </div>
                  </button>
                ))}
                {tickets !== null && shown.length === 0 && <div className="empty">{tickets.length ? 'No matching conversations' : 'No conversations yet. Start one below.'}</div>}
              </div>
              <button className="newticket" type="button" onClick={() => setView('new')}>＋ Start a new conversation</button>
            </div>

            <div className={`view chatview ${view === 'chat' ? 'active' : ''}`}>
              <div className="chatbar">
                <button className="back" type="button" onClick={() => setView('inbox')} aria-label="Back">←</button>
                <div className="chatname">{current?.title || 'Conversation'}</div>
                <div className="chatstatus">● {current?.status === 'Closed' ? 'Resolved' : 'Active'}</div>
              </div>
              <div className="messages" ref={messagesRef}>
                {messages.map((m) => (
                  <div key={m.id} className={`bubble ${m.from === 'user' ? 'mine' : ''}`}>
                    {m.text}
                    <small>{m.from === 'user' ? (me.name || 'You') : (m.name || 'Support team')}{m.at ? ` · ${timeAgo(m.at)}` : ''}</small>
                  </div>
                ))}
              </div>
              <form className="replybox" onSubmit={(e) => { e.preventDefault(); sendReply(); }}>
                <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder={current?.status === 'Closed' ? 'This conversation is resolved' : 'Write a reply...'}
                  disabled={current?.status === 'Closed'} autoComplete="off" aria-label="Write a reply" />
                <button type="submit" aria-label="Send" disabled={busy || !reply.trim() || current?.status === 'Closed'}>↗</button>
              </form>
            </div>

            <div className={`view ${view === 'new' ? 'active' : ''}`}>
              <div className="startbox">
                <div style={{ fontSize: 23 }}>✳</div>
                <h3>How can we help?</h3>
                <p>Create a support ticket and tell us what you're working through. Our team will get back to you.</p>
                <form onSubmit={(e) => { e.preventDefault(); createTicket(); }}>
                  <label htmlFor="clay-subject">Subject</label>
                  <input id="clay-subject" required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Trouble with my account" />
                  <label htmlFor="clay-description">Describe your issue</label>
                  <textarea id="clay-description" required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Tell us a little more..." />
                  <button className="submit" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create support ticket ↗'}</button>
                </form>
                {error && <p role="alert" style={{ color: '#ed6b5d', fontSize: 11, marginTop: 8 }}>{error}</p>}
              </div>
            </div>
          </div>

          <footer className="footer">Made with <span>✳</span> · Support that feels human</footer>
        </section>
      </div>
    </div>
  );
}
