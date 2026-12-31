/**
 * MarketplaceHero — the top band of the marketplace. White-to-blue paper with a grain (fractal noise), and on the right
 * a black and red composition: a block, a cosmic-red disc cut by a paper arc, and one red square on a hairline.
 * It is a fixed light band in both themes (the paper look is the point), so its text uses its own dark ink.
 */
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='p'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.2  0 0 0 0 0.25  0 0 0 0 0.35  0 0 0 0.55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23p)'/%3E%3C/svg%3E\")";

const INK = '#0b0b0c';
const RED = '#FF2D55';

export function MarketplaceHero({ count }: { count: number }) {
  return (
    <section
      className="relative h-44 overflow-hidden rounded-2xl ring-1 ring-black/5 md:h-48"
      style={{ background: 'linear-gradient(180deg, #ffffff 0%, #eef4fb 48%, #d7e5f6 100%)' }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.32] mix-blend-multiply" style={{ backgroundImage: GRAIN }} />
      <svg aria-hidden viewBox="0 0 420 190" preserveAspectRatio="xMaxYMid meet" className="absolute inset-y-0 right-0 h-full w-[58%]">
        <rect x="236" y="0" width="184" height="190" fill={INK} />
        <circle cx="312" cy="112" r="58" fill={RED} />
        <path d="M254 190 A58 58 0 0 1 312 132 L312 190 Z" fill="#eef4fb" />
        <rect x="360" y="20" width="26" height="26" fill={RED} />
        <line x1="236" y1="20" x2="420" y2="20" stroke={INK} strokeWidth="1" />
        <line x1="0" y1="176" x2="236" y2="176" stroke={INK} strokeOpacity="0.18" strokeWidth="1" />
      </svg>
      <div className="relative flex h-full max-w-[60%] flex-col justify-center gap-2 pl-6 md:pl-8">
        <h1 className="text-3xl font-semibold leading-none text-zinc-950 md:text-4xl">Marketplace</h1>
        <p className="text-sm text-zinc-700">Open-source apps, deployed in one step. You pay only for the memory and traffic they use.</p>
        <p className="text-xs text-zinc-600 tabular-nums">{count} apps · from $4.00 a month</p>
      </div>
    </section>
  );
}
