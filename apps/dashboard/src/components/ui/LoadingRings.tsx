/**
 * LoadingRings — Animated concentric rings loading indicator
 * Used on the AppViewerPage while waiting for app to start
 */
export function LoadingRings({ color = 'hsl(var(--primary))' }: { color?: string }) {
  return (
    <div className="relative w-48 h-48">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="absolute inset-0 rounded-full border-2 opacity-60"
          style={{
            borderColor: color,
            transform: `scale(${0.3 + i * 0.14})`,
            animation: `pulse-ring ${1.5 + i * 0.2}s ease-in-out infinite`,
            animationDelay: `${i * 0.15}s`,
          }}
        />
      ))}
      <style>{`
        @keyframes pulse-ring {
          0%, 100% { opacity: 0.2; transform: scale(var(--tw-scale-x, 1)); }
          50% { opacity: 0.8; transform: scale(calc(var(--tw-scale-x, 1) * 1.05)); }
        }
      `}</style>
    </div>
  );
}
