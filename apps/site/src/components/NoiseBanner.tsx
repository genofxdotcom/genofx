/**
 * NoiseBanner — Static noise gradient banner with centered h1
 *
 * Style: Mesh/freeform gradient — multiple overlapping radial-gradient blobs
 * of the given color and its dark shades placed at irregular positions on a
 * near-black base. Produces an organic, non-linear color distribution.
 *
 * Noise grain is DARK (not white) — achieved by inverting and darkening
 * the feTurbulence output before blending, so grains appear as dark specks
 * or colored specks rather than white dots.
 */

interface NoiseBannerProps {
  color: string;
  title: string;
  pattern?: number;
  subtitle?: string;
}

export const NoiseBanner = ({ color, title, pattern = 1, subtitle }: NoiseBannerProps) => {
  const darken = (hex: string, factor: number) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`;
  };

  const dark = darken(color, 0.25);
  const mid = darken(color, 0.5);

  const getBackground = () => {
    switch (pattern) {
      case 1:
        return `
          radial-gradient(ellipse 55% 50% at 15% 35%, ${color} 0%, transparent 65%),
          radial-gradient(ellipse 40% 60% at 75% 70%, ${mid} 0%, transparent 60%),
          radial-gradient(ellipse 50% 35% at 60% 20%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 35% 45% at 90% 45%, ${mid} 0%, transparent 60%),
          #0a0a0f
        `;
      case 2:
        return `
          radial-gradient(ellipse 45% 55% at 80% 25%, ${color} 0%, transparent 60%),
          radial-gradient(ellipse 50% 40% at 25% 65%, ${mid} 0%, transparent 65%),
          radial-gradient(ellipse 60% 30% at 50% 85%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 30% 50% at 10% 20%, ${mid} 0%, transparent 60%),
          #0a0a0f
        `;
      case 3:
        return `
          radial-gradient(ellipse 50% 45% at 70% 60%, ${color} 0%, transparent 60%),
          radial-gradient(ellipse 55% 35% at 20% 30%, ${mid} 0%, transparent 65%),
          radial-gradient(ellipse 35% 55% at 45% 80%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 40% 40% at 85% 15%, ${mid} 0%, transparent 60%),
          #0a0a0f
        `;
      case 4:
        return `
          radial-gradient(ellipse 60% 40% at 30% 50%, ${color} 0%, transparent 60%),
          radial-gradient(ellipse 45% 55% at 80% 30%, ${mid} 0%, transparent 65%),
          radial-gradient(ellipse 40% 50% at 55% 75%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 50% 35% at 15% 80%, ${mid} 0%, transparent 60%),
          #0a0a0f
        `;
      case 5:
        return `
          radial-gradient(ellipse 45% 50% at 65% 40%, ${color} 0%, transparent 60%),
          radial-gradient(ellipse 55% 40% at 20% 75%, ${mid} 0%, transparent 65%),
          radial-gradient(ellipse 35% 60% at 85% 70%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 50% 30% at 40% 15%, ${mid} 0%, transparent 60%),
          #0a0a0f
        `;
      case 6:
        return `
          radial-gradient(ellipse 50% 45% at 40% 60%, ${color} 0%, transparent 60%),
          radial-gradient(ellipse 40% 55% at 75% 25%, ${mid} 0%, transparent 65%),
          radial-gradient(ellipse 55% 35% at 15% 40%, ${dark} 0%, transparent 55%),
          radial-gradient(ellipse 35% 50% at 60% 85%, ${mid} 0%, transparent 60%),
          radial-gradient(ellipse 30% 30% at 90% 80%, ${dark} 0%, transparent 50%),
          #0a0a0f
        `;
      default:
        return `
          radial-gradient(ellipse 50% 50% at 50% 50%, ${color} 0%, transparent 60%),
          #0a0a0f
        `;
    }
  };

  const filterId = `banner-noise-${pattern}`;

  return (
    <div
      className="relative w-full overflow-hidden"
      style={{ height: '220px', background: getBackground() }}
    >
      {/* SVG noise — dark/colored grain (not white) */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ opacity: 0.6 }}
      >
        <filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.75"
            numOctaves="4"
            seed={pattern * 37}
            stitchTiles="stitch"
            result="noise"
          />
          <feColorMatrix type="saturate" values="0" in="noise" result="grainBW" />
          {/* Invert + darken: makes grains dark instead of white */}
          <feComponentTransfer in="grainBW" result="darkGrain">
            <feFuncR type="table" tableValues="0.4 0" />
            <feFuncG type="table" tableValues="0.4 0" />
            <feFuncB type="table" tableValues="0.4 0" />
          </feComponentTransfer>
          <feBlend in="SourceGraphic" in2="darkGrain" mode="multiply" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#${filterId})`} fill="transparent" />
      </svg>

      {/* Content */}
      <div className="relative z-10 h-full flex flex-col items-center justify-center px-4">
        <h1 className="text-3xl md:text-4xl lg:text-5xl font-semibold text-white text-center  drop-shadow-lg">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-3 text-sm md:text-base text-white/70 text-center max-w-lg">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
