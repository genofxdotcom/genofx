/**
 * FloatingField — a few large brand-coloured vectors behind the homepage hero. Deliberately few and big,
 * so they read as deliberate shapes, not scatter. Motion is off for reduced-motion users.
 */
const PURPLE = "#3C24DB";
const RED = "#FF2D55";

const SHAPES: { kind: "ring" | "disc" | "tri" | "wave"; x: number; y: number; s: number; c: string; d: number; o: number }[] = [
  // Small, and only at the corners and edges of the top of the page. Nothing sits in the middle.
  { kind: "ring", x: -3, y: -4, s: 130, c: PURPLE, d: 0, o: 0.4 },
  { kind: "disc", x: 94, y: -3, s: 64, c: RED, d: 2, o: 0.35 },
  { kind: "tri", x: -1, y: 24, s: 70, c: RED, d: 4, o: 0.3 },
  { kind: "ring", x: 95, y: 20, s: 96, c: PURPLE, d: 3, o: 0.3 },
  { kind: "disc", x: 88, y: -2, s: 34, c: PURPLE, d: 1, o: 0.35 },
  { kind: "wave", x: -2, y: 4, s: 90, c: RED, d: 5, o: 0.3 },
];

function Shape({ s }: { s: (typeof SHAPES)[number] }) {
  const body =
    s.kind === "ring" ? <circle cx="50" cy="50" r="44" fill="none" stroke={s.c} strokeWidth="1.6" />
    : s.kind === "disc" ? <circle cx="50" cy="50" r="42" fill={s.c} />
    : s.kind === "tri" ? <polygon points="50,6 94,90 6,90" fill="none" stroke={s.c} strokeWidth="1.6" />
    : <path d="M-4 62 C 20 20, 40 100, 56 52 S 90 10, 104 42" fill="none" stroke={s.c} strokeWidth="2.2" strokeLinecap="round" />;
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      className="floating-shape absolute"
      style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, animationDelay: `${s.d}s`, opacity: s.o }}
    >
      {body}
    </svg>
  );
}

/** Top-of-page fade for the homepage only. It starts lit and falls off gradually into the page colour (no hard edge). */
const FADE = "linear-gradient(to bottom, black 0%, rgba(0,0,0,0.78) 22%, rgba(0,0,0,0.42) 50%, rgba(0,0,0,0.14) 78%, transparent 100%)";

export function FloatingField({ height = 760 }: { height?: number }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-[5] overflow-hidden" style={{ height }}>
      <div
        className="absolute inset-0"
        style={{
          background: "radial-gradient(ellipse 70% 60% at 50% 0%, hsl(var(--foreground) / 0.10) 0%, hsl(var(--foreground) / 0.04) 45%, transparent 75%)",
          maskImage: FADE,
          WebkitMaskImage: FADE,
        }}
      />
      {SHAPES.map((s, i) => <Shape key={i} s={s} />)}
    </div>
  );
}
