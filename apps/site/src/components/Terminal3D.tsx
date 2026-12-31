/**
 * Terminal3D — the Act 3 "LIVE" element. A terminal window floating in 3D
 * perspective (rotateX 8°, rotateY 10° resting tilt, spring physics), where a
 * deploy command types itself line by line and the URL flips to green LIVE.
 * No mp4 — pure components, spring physics, reduced-motion → static + typed output.
 */
import { motion, useMotionValue, useSpring, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

const LINES = [
  { text: "$ genofx deploy --project my-app", type: "cmd" },
  { text: "→ Building... (npm install + vite build)", type: "out", delay: 600 },
  { text: "→ Uploading to edge... ", type: "out", delay: 900 },
  { text: "✓ Deployed → https://my-app.genofx.page", type: "success", delay: 500 },
  { text: "✓ Bindings → KV CACHE, R2 FILES, cron */5 * * * *", type: "success", delay: 200 },
  { text: "✓ Build time is shown per deploy, from your repo", type: "success", delay: 200 },
  { text: "LIVE. Rollback to any version from the dashboard.", type: "live", delay: 400 },
];

export function Terminal3D({ className = "" }: { className?: string }) {
  const reduce = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rx = useMotionValue(8);
  const ry = useMotionValue(10);
  const springRx = useSpring(rx, { stiffness: 300, damping: 25, mass: 0.8 });
  const springRy = useSpring(ry, { stiffness: 300, damping: 25, mass: 0.8 });
  const [visibleLines, setVisibleLines] = useState(reduce ? LINES.length : 0);

  // Type the deploy log when in view
  useEffect(() => {
    if (reduce) return;
    let timer: ReturnType<typeof setTimeout>;
    let i = 0;
    const typeNext = () => {
      if (i >= LINES.length) return;
      setVisibleLines(++i);
      timer = setTimeout(typeNext, LINES[i - 1].delay || 300);
    };
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { timer = setTimeout(typeNext, 400); obs.disconnect(); }
    }, { threshold: 0.3 });
    if (wrapRef.current) obs.observe(wrapRef.current);
    return () => { clearTimeout(timer); obs.disconnect(); };
  }, [reduce]);

  const onMove = (e: React.PointerEvent) => {
    if (reduce) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    ry.set(10 + nx * 12); // resting 10° ± 6°
    rx.set(8 - ny * 12);  // resting 8° ± 6°
  };
  const onLeave = () => { rx.set(8); ry.set(10); };

  return (
    <div ref={wrapRef} onPointerMove={onMove} onPointerLeave={onLeave} className={`[perspective:1200px] ${className}`}>
      <motion.div
        style={{ rotateX: reduce ? 0 : springRx, rotateY: reduce ? 0 : springRy, transformStyle: "preserve-3d" }}
        className="relative rounded-2xl border border-white/15 bg-[#0d1117]/95 shadow-[0_20px_80px_-20px_rgba(110,26,244,0.35)] overflow-hidden will-change-transform"
      >
        {/* Title bar */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10 bg-white/[0.03]">
          <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
          <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
          <span className="h-3 w-3 rounded-full bg-[#28c840]" />
          <span className="ml-3 text-[11px] font-mono text-white/40">genofx — deploy</span>
        </div>
        {/* Typed lines */}
        <div className="p-5 font-mono text-[12px] leading-6 min-h-[180px]">
          {LINES.slice(0, visibleLines).map((l, i) => (
            <motion.div
              key={i}
              initial={reduce ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15 }}
              className={
                l.type === "cmd" ? "text-white/90" :
                l.type === "out" ? "text-white/50" :
                l.type === "success" ? "text-emerald-400" :
                "text-[#FF2D55] font-semibold mt-2"
              }
            >
              {l.type === "live" ? (
                <span className="inline-flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FF2D55] opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#FF2D55]" />
                  </span>
                  {l.text}
                </span>
              ) : l.text}
            </motion.div>
          ))}
          {visibleLines < LINES.length && !reduce && (
            <span className="inline-block w-2 h-4 bg-white/70 animate-pulse align-text-top" />
          )}
        </div>
        {/* Live URL chip */}
        {visibleLines >= 4 && (
          <motion.a
            href="https://dash.genofx.com/auth/signup"
            initial={reduce ? false : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="absolute bottom-4 right-4 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono text-emerald-400 hover:bg-emerald-500/25 transition-colors"
          >
            https://my-app.genofx.page ↗
          </motion.a>
        )}
      </motion.div>
    </div>
  );
}