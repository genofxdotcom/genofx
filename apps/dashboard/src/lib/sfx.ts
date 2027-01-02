/**
 * Interface sound effects: a tiny player for the uisfx "arcade" clips in /sfx (see knowledge/dev/sfx-plan-2026-12-25.md).
 * One module for the dashboard and Lumina. Lumina's copy is written by scripts/sfx-sync.cjs.
 *
 * - Clips are fetched and decoded once, after the first user gesture (browsers block audio before that).
 * - A click (or keyboard activation) on a button, link, tab, option, switch, checkbox or radio plays a cue.
 * - Elements opt in or out with data-sfx="<cue>" or data-sfx="off" (an ancestor with data-sfx="off" silences its children).
 * - Minimum 45 ms between clips. A failed load is silent.
 */

export type Cue =
  | 'hover' | 'press' | 'select' | 'open' | 'close' | 'back' | 'copy' | 'delete'
  | 'success' | 'error' | 'complete' | 'achievement';

const CUES: Cue[] = ['hover', 'press', 'select', 'open', 'close', 'back', 'copy', 'delete', 'success', 'error', 'complete', 'achievement'];
const PREF_KEY = 'genofx:sfx';
const VOLUME = 0.06; // barely audible: a sound is a cue, not a soundtrack
const MIN_GAP_MS = 45;

let base = '/sfx';
let defaultOn = false; // sound effects are off until the person turns them on
let ctx: AudioContext | null = null;
let lastAt = 0;
const buffers = new Map<Cue, Promise<AudioBuffer | null>>();

declare global { interface Window { __genofxSfx?: { plays: number; enabled: boolean; last: string | null } } }

function stateObj() {
  if (typeof window === 'undefined') return null;
  if (!window.__genofxSfx) window.__genofxSfx = { plays: 0, enabled: false, last: null };
  return window.__genofxSfx;
}

/** Sets where the clips live and whether sound is on until the visitor chooses (dashboard: on; Lumina: off). */
export function sfxInit(opts: { base?: string; defaultOn?: boolean } = {}) {
  if (opts.base) base = opts.base.replace(/\/$/, '');
  if (typeof opts.defaultOn === 'boolean') defaultOn = opts.defaultOn;
  const s = stateObj();
  if (s) s.enabled = sfxIsEnabled();
  unlockOnGesture();
}

export function sfxIsEnabled(): boolean {
  try {
    const v = localStorage.getItem(PREF_KEY);
    if (v === 'on') return true;
    if (v === 'off') return false;
  } catch { /* storage blocked: use the default */ }
  return defaultOn;
}

export function sfxSetEnabled(on: boolean) {
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
  const s = stateObj();
  if (s) s.enabled = on;
  if (on) unlockOnGesture();
}

function unlockOnGesture() {
  if (typeof document === 'undefined') return;
  const go = () => {
    void getCtx();
    // fetch and decode every clip now (about 50 KB), so the first click is silent-free and immediate
    for (const cue of CUES) void loadBuffer(cue);
    document.removeEventListener('pointerdown', go, true);
    document.removeEventListener('keydown', go, true);
  };
  document.addEventListener('pointerdown', go, true);
  document.addEventListener('keydown', go, true);
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function loadBuffer(cue: Cue): Promise<AudioBuffer | null> {
  let p = buffers.get(cue);
  if (!p) {
    p = (async () => {
      const c = getCtx();
      if (!c) return null;
      try {
        const res = await fetch(`${base}/${cue}.mp3`);
        if (!res.ok) return null;
        return await c.decodeAudioData(await res.arrayBuffer());
      } catch { return null; }
    })();
    buffers.set(cue, p);
  }
  return p;
}

/** Plays one cue now, if sound is on and the gap since the last clip has passed. */
export async function play(cue: Cue): Promise<void> {
  if (!sfxIsEnabled() || !CUES.includes(cue)) return;
  const now = performance.now();
  if (now - lastAt < MIN_GAP_MS) return;
  lastAt = now;
  const c = getCtx();
  if (!c) return;
  const buf = await loadBuffer(cue);
  if (!buf) return;
  const src = c.createBufferSource();
  const gain = c.createGain();
  gain.gain.value = VOLUME;
  src.buffer = buf;
  src.connect(gain).connect(c.destination);
  src.start();
  const s = stateObj();
  if (s) { s.plays += 1; s.last = cue; }
}

// ─── which element plays what ────────────────────────────────────────

const SELECTABLE = ['tab', 'option', 'menuitemradio', 'menuitemcheckbox', 'switch', 'checkbox', 'radio'];

function cueFor(el: Element): Cue | null {
  const marked = el.closest('[data-sfx]') as HTMLElement | null;
  if (marked) {
    const v = marked.dataset.sfx || '';
    if (v === 'off') return null;
    if (CUES.includes(v as Cue)) return v as Cue;
  }
  if (el.closest('[data-sfx="off"]')) return null;
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'menuitem' || role === 'button') return 'press';
  if (SELECTABLE.includes(role)) return 'select';
  const tag = el.tagName;
  if (tag === 'BUTTON') return 'press';
  if (tag === 'A' && (el as HTMLAnchorElement).href) return 'open';
  if (tag === 'INPUT') {
    const t = (el as HTMLInputElement).type;
    if (t === 'checkbox' || t === 'radio') return 'select';
    if (t === 'button' || t === 'submit' || t === 'reset') return 'press';
  }
  return null;
}

function disabled(el: Element): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  return el.getAttribute('aria-disabled') === 'true';
}

/** One delegated listener for the whole page: no per-component wiring. */
export function installSfxListeners() {
  if (typeof document === 'undefined' || (window as any).__genofxSfxInstalled) return;
  (window as any).__genofxSfxInstalled = true;
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    if (!target || !target.closest) return;
    const el = target.closest('button, a[href], [role], input, [data-sfx]') as Element | null;
    if (!el || disabled(el)) return;
    const cue = cueFor(el);
    if (cue) void play(cue);
  }, true);
}

/** Toasts play success and error (the dashboard's sonner toast). Call once. */
export function installToastSfx(toast: any) {
  if (!toast || toast.__sfxInstalled) return;
  const ok = toast.success, err = toast.error;
  toast.success = (...a: any[]) => { void play('success'); return ok(...a); };
  toast.error = (...a: any[]) => { void play('error'); return err(...a); };
  toast.__sfxInstalled = true;
}
