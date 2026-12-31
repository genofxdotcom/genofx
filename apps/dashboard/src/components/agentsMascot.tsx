import React, { useEffect, useRef, useState } from 'react';
import { motion, type Variants } from 'framer-motion';

export type MascotName = 'pip' | 'mochi' | 'byte' | 'nori' | 'zig';
export type MascotState = 'idle' | 'thinking' | 'working' | 'success' | 'error' | 'waiting' | 'excited';
type Props = { name: MascotName; state?: MascotState; size?: number | string; className?: string; interactive?: boolean; title?: string };

/**
 * GenofX agents — ONE face system, five distinct shapes.
 *
 * Face language (Grok-bots inspired, our shapes): perfectly flat single-fill
 * bodies, no highlights, no gradients, no glow. BLACK eyes that MOVE — random
 * glances, natural blinks, and state expressions all come from eye transforms:
 *   idle      neutral dots, occasional glance
 *   thinking  eyes drift up-left, slow blinks
 *   working   steady side-to-side tracking (like reading)
 *   success   happy squint (scaleY pinch)
 *   error     flat-top slant (one brow down)
 *   excited   wide open (scale up) + quick blinks
 */

const INK = '#000000'; // eyes are always pure black — persistent, brand-independent

// name -> single flat fill (deep tone used for the shadow ellipse ONLY, very subtle)
const PALETTE: Record<MascotName, { fill: string; deep: string }> = {
  pip:   { fill: '#818cf8', deep: '#4f46e5' }, // indigo — Builder
  mochi: { fill: '#f9a8d4', deep: '#db2777' }, // pink — Designer
  byte:  { fill: '#5eead4', deep: '#0d9488' }, // teal — Engineer
  nori:  { fill: '#fcd34d', deep: '#d97706' }, // amber — Planner
  zig:   { fill: '#86efac', deep: '#16a34a' }, // green — Deployer
};

const ease = [0.22, 1, 0.36, 1] as const;
const float: Variants = {
  idle: { y: [0, -2, 0] },
  thinking: { y: [0, -1.5, 0], rotate: [0, 2, 0] },
  working: { y: [0, -3, 0] },
  waiting: { y: [0, 1, 0] },
  excited: { y: [0, -5, 0] },
  success: { y: [0, -10, 0], scale: [1, 1.06, 0.97, 1] },
  error: { x: [0, -2.5, 2.5, -1, 0] },
};
const tr = (s: MascotState) =>
  s === 'success' ? { duration: 0.7, ease } :
  s === 'error' ? { duration: 0.4, ease } :
  { duration: 3, repeat: Infinity, ease: 'easeInOut' as const };

/** Random integer in range, rerolled by the caller's timer. */
function useGlance(state: MascotState) {
  // gaze: [dx, dy] eye offset; blink: 0|1; rerolled on independent random timers
  const [gaze, setGaze] = useState<[number, number]>([0, 0]);
  const [blink, setBlink] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const schedule = () => {
      const next = 900 + Math.random() * 2200;
      const t = setTimeout(() => {
        if (state === 'working') setGaze([Math.random() < 0.5 ? -4 : 4, 0]);        // steady tracking
        else if (state === 'thinking') setGaze([-3.5, -3]);                          // up-left
        else if (state === 'error') setGaze([0, 2]);                                 // down
        else setGaze([(Math.random() * 2 - 1) * 4, (Math.random() * 2 - 1) * 2]);    // idle wander
        schedule();
      }, next);
      timers.current.push(t);
    };
    const blinkLoop = () => {
      const t = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 130);
        blinkLoop();
      }, 1800 + Math.random() * 3400);
      timers.current.push(t);
    };
    schedule(); blinkLoop();
    return () => { timers.current.forEach(clearTimeout); timers.current = []; };
  }, [state]);
  return { gaze, blink };
}

/** The shared face: two black eyes that glance + blink; expression from state. */
function Face({ cx = 50, eyeY = 50, gap = 9, state }: { cx?: number; eyeY?: number; gap?: number; state: MascotState }) {
  const { gaze, blink } = useGlance(state);
  const [dx, dy] = gaze;

  // per-state eye transforms (expression = eye shape, never a color change)
  const happy = state === 'success' || state === 'excited';
  const angry = state === 'error';
  const wide = state === 'excited';
  const eyeScaleY = blink ? 0.08 : happy ? 0.45 : wide ? 1.25 : 1;
  const eyeR = wide ? 3.6 : 3.1;
  const rotL = angry ? -12 : 0;   // left eye tilts one way…
  const rotR = angry ? 12 : 0;    // …right the other = flat angry stare

  const Eye = ({ ex, rotate }: { ex: number; rotate: number }) => (
    <motion.g
      animate={{ x: dx, y: dy, rotate, scaleY: eyeScaleY }}
      transition={{ type: 'spring', stiffness: 260, damping: 22 }}
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
    >
      <circle cx={ex} cy={eyeY} r={eyeR} fill={INK} />
    </motion.g>
  );

  return (
    <>
      <Eye ex={cx - gap} rotate={rotL} />
      <Eye ex={cx + gap} rotate={rotR} />
      {/* minimal mouth — a calm line, tiny arc on happy */}
      {happy
        ? <path d={`M${cx - 5.5} ${eyeY + 9}Q${cx} ${eyeY + 14} ${cx + 5.5} ${eyeY + 9}`} fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        : angry
        ? <path d={`M${cx - 4} ${eyeY + 12}L${cx + 4} ${eyeY + 11}`} fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        : <path d={`M${cx - 3} ${eyeY + 11}Q${cx} ${eyeY + 12.5} ${cx + 3} ${eyeY + 11}`} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />}
    </>
  );
}

function Shell({ children, state }: { children: React.ReactNode; state: MascotState }) {
  return <motion.g variants={float} animate={state} transition={tr(state)}>{children}</motion.g>;
}

// pip — rounded square, little antenna. The generalist builder.
function Pip({ state }: { state: MascotState }) {
  const c = PALETTE.pip;
  return <Shell state={state}>
    <ellipse cx="50" cy="86" rx="20" ry="4" fill={c.deep} opacity=".12" />
    <motion.line x1="50" y1="26" x2="50" y2="17" stroke={c.deep} strokeWidth="2.5" strokeLinecap="round"
      animate={state === 'working' ? { rotate: [-8, 8, -8] } : {}} transition={{ duration: 1, repeat: Infinity }} style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }} />
    <circle cx="50" cy="15" r="3" fill={c.fill} stroke={c.deep} strokeWidth="2" />
    <rect x="26" y="28" width="48" height="52" rx="16" fill={c.fill} stroke={c.deep} strokeWidth="3" />
    <Face eyeY={52} state={state} />
  </Shell>;
}

// mochi — soft blob. The designer.
function Mochi({ state }: { state: MascotState }) {
  const c = PALETTE.mochi;
  return <Shell state={state}>
    <ellipse cx="50" cy="87" rx="22" ry="4" fill={c.deep} opacity=".12" />
    <path d="M24 55C24 36 36 26 50 26C64 26 76 36 76 55C76 72 65 82 50 82C35 82 24 72 24 55Z" fill={c.fill} stroke={c.deep} strokeWidth="3" />
    <Face eyeY={54} state={state} />
  </Shell>;
}

// byte — chunky robot head with side bolts. The engineer.
function Byte({ state }: { state: MascotState }) {
  const c = PALETTE.byte;
  return <Shell state={state}>
    <ellipse cx="50" cy="87" rx="21" ry="4" fill={c.deep} opacity=".12" />
    <line x1="30" y1="52" x2="22" y2="52" stroke={c.deep} strokeWidth="3" strokeLinecap="round" />
    <line x1="70" y1="52" x2="78" y2="52" stroke={c.deep} strokeWidth="3" strokeLinecap="round" />
    <circle cx="20" cy="52" r="3" fill={c.fill} stroke={c.deep} strokeWidth="1.8" />
    <circle cx="80" cy="52" r="3" fill={c.fill} stroke={c.deep} strokeWidth="1.8" />
    <rect x="30" y="30" width="40" height="50" rx="12" fill={c.fill} stroke={c.deep} strokeWidth="3" />
    <Face eyeY={49} gap={8} state={state} />
  </Shell>;
}

// nori — pentagon (compass/planner). The planner.
function Nori({ state }: { state: MascotState }) {
  const c = PALETTE.nori;
  return <Shell state={state}>
    <ellipse cx="50" cy="87" rx="21" ry="4" fill={c.deep} opacity=".12" />
    <path d="M50 24L76 43L66 76H34L24 43Z" fill={c.fill} stroke={c.deep} strokeWidth="3" strokeLinejoin="round" />
    <Face eyeY={50} state={state} />
  </Shell>;
}

// zig — upward triangle / rocket. The deployer.
function Zig({ state }: { state: MascotState }) {
  const c = PALETTE.zig;
  return <Shell state={state}>
    <ellipse cx="50" cy="87" rx="20" ry="4" fill={c.deep} opacity=".12" />
    <path d="M50 22L74 78H26Z" fill={c.fill} stroke={c.deep} strokeWidth="3" strokeLinejoin="round" />
    <Face eyeY={58} gap={7} state={state} />
  </Shell>;
}

const map = { pip: Pip, mochi: Mochi, byte: Byte, nori: Nori, zig: Zig } as const;

export function GenofXMascot({ name, state = 'idle', size = 180, className, interactive = true, title }: Props) {
  const C = map[name] || Pip;
  return (
    <motion.svg width={size} height={size} viewBox="0 0 100 100" className={className}
      role={title ? 'img' : 'presentation'} aria-label={title}
      whileHover={interactive ? { scale: 1.04 } : undefined} transition={{ duration: 0.25 }}
      style={{ overflow: 'visible' }}>
      {title && <title>{title}</title>}
      <C state={state} />
    </motion.svg>
  );
}

// Expose the palette so other UI (pills, animation) can match agent colors.
export const MASCOT_COLORS = PALETTE;

export const PipMascot = (p: Omit<Props, 'name'>) => <GenofXMascot {...p} name="pip" />;
export const MochiMascot = (p: Omit<Props, 'name'>) => <GenofXMascot {...p} name="mochi" />;
export const ByteMascot = (p: Omit<Props, 'name'>) => <GenofXMascot {...p} name="byte" />;
export const NoriMascot = (p: Omit<Props, 'name'>) => <GenofXMascot {...p} name="nori" />;
export const ZigMascot = (p: Omit<Props, 'name'>) => <GenofXMascot {...p} name="zig" />;
