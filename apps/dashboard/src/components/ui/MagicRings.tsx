/**
 * MagicRings — Soft, blurred animated loading rings
 * No sharp borders/corners. Rings are separated with glow effect.
 */

interface MagicRingsProps {
  color?: string;
  size?: number;
  ringCount?: number;
  children?: React.ReactNode;
}

export function MagicRings({ color = '#3C24DB', size = 400, ringCount = 6, children }: MagicRingsProps) {
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      {/* Rings — soft, blurred, separated */}
      {Array.from({ length: ringCount }).map((_, i) => {
        const scale = 0.35 + i * 0.11;
        const opacity = 0.6 - i * 0.07;
        return (
          <div
            key={i}
            className="absolute inset-0 rounded-full animate-spin"
            style={{
              border: `2px solid`,
              borderColor: `${color}${Math.round(opacity * 255).toString(16).padStart(2, '0')}`,
              borderTopColor: 'transparent',
              borderRightColor: 'transparent',
              transform: `scale(${scale})`,
              animationDuration: `${5 + i * 1.2}s`,
              animationTimingFunction: 'linear',
              animationDirection: i % 2 === 0 ? 'normal' : 'reverse',
              filter: `blur(${2 + i * 0.8}px)`,
              opacity: opacity,
            }}
          />
        );
      })}
      {/* Outer soft glow */}
      <div
        className="absolute inset-0 rounded-full animate-pulse"
        style={{
          background: `radial-gradient(circle, ${color}10 0%, transparent 60%)`,
          filter: 'blur(40px)',
          transform: 'scale(1.3)',
          animationDuration: '3s',
        }}
      />
      {/* Inner subtle glow */}
      <div
        className="absolute rounded-full"
        style={{
          width: '30%',
          height: '30%',
          background: `radial-gradient(circle, ${color}20 0%, transparent 70%)`,
          filter: 'blur(20px)',
        }}
      />
      {/* Center content */}
      <div className="relative z-10 flex flex-col items-center justify-center text-center px-4">
        {children}
      </div>
    </div>
  );
}
