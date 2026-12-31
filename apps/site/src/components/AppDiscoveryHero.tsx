/**
 * AppDiscoveryHero — Cloud OS v3
 *
 * Animation sequence (all within 100vh, no scroll needed):
 * 1. "Cloud OS" heading appears large and centered (fills viewport)
 * 2. After 1s, heading shrinks and moves to top
 * 3. Cloud computer visual fades in below
 * 4. Sun glow intensity animates from 0 to full
 * 5. CTA button appears last
 *
 * Uses Orbitron (font-space) for the heading.
 */
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";

export const AppDiscoveryHero = () => {
  return (
    <section className="relative overflow-hidden h-[100vh] max-h-[100vh] flex flex-col items-center justify-center" style={{
      background: `
        radial-gradient(ellipse 50% 40% at 15% 25%, #2d1055 0%, transparent 70%),
        radial-gradient(ellipse 40% 55% at 75% 70%, #6e1af4 0%, transparent 60%),
        radial-gradient(ellipse 60% 35% at 55% 15%, #3b1177 0%, transparent 65%),
        radial-gradient(ellipse 45% 50% at 85% 30%, #1a0833 0%, transparent 70%),
        radial-gradient(ellipse 55% 45% at 30% 80%, #4a1590 0%, transparent 60%),
        #0a0514
      `
    }}>
      {/* SVG noise — colored grain (matches gradient, no grey/white) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg" style={{ opacity: 0.4 }}>
        <filter id="hero-noise" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="4" seed="7" stitchTiles="stitch" result="noise" />
          <feColorMatrix type="saturate" values="0" in="noise" result="grainBW" />
          <feComponentTransfer in="grainBW" result="darkGrain">
            <feFuncR type="table" tableValues="0.04 0.12" />
            <feFuncG type="table" tableValues="0.02 0.05" />
            <feFuncB type="table" tableValues="0.08 0.2" />
            <feFuncA type="table" tableValues="0 0.5" />
          </feComponentTransfer>
          <feBlend in="SourceGraphic" in2="darkGrain" mode="screen" />
        </filter>
        <rect width="100%" height="100%" filter="url(#hero-noise)" fill="transparent" />
      </svg>

      {/* Content container */}
      <div className="container relative z-10 mx-auto px-4 flex flex-col items-center">
        {/* Heading: starts large centered, then shrinks and moves up */}
        <motion.h1
          initial={{ opacity: 0, scale: 1.3, y: 0 }}
          animate={{ opacity: 1, scale: 1, y: -20 }}
          transition={{
            opacity: { duration: 0.6, ease: "easeOut" },
            scale: { duration: 1.2, delay: 0.8, ease: [0.16, 1, 0.3, 1] },
            y: { duration: 1.2, delay: 0.8, ease: [0.16, 1, 0.3, 1] },
          }}
          className="text-5xl sm:text-6xl md:text-7xl lg:text-8xl font-black leading-[0.9]  text-foreground font-space text-center"
        >
          Ship Code
        </motion.h1>

        {/* Description */}
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 1.4, ease: "easeOut" }}
          className="mt-4 max-w-md text-base md:text-lg text-muted-foreground leading-relaxed text-center"
        >
          Functions. Pages. Jobs. Storage. One platform, one meter, unlimited bandwidth.
        </motion.p>

        {/* CTA */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 1.7, ease: "easeOut" }}
          className="mt-6"
        >
          <Button
            size="lg"
            className="h-12 px-8 text-base font-semibold rounded-xl bg-white text-black hover:bg-white/90"
            asChild
          >
            <a href="https://dash.genofx.com/auth/signup">Start Building Free</a>
          </Button>
        </motion.div>

        {/* Cloud Computer Visual — reveals after heading shrinks */}
        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, delay: 1.8, ease: [0.16, 1, 0.3, 1] }}
          className="mt-8 w-full max-w-sm sm:max-w-md md:max-w-lg lg:max-w-xl"
        >
          <div className="relative rounded-xl border border-border/60 bg-card/60 backdrop-blur-sm shadow-2xl shadow-[#6e1af4]/10 overflow-hidden">
            {/* Title bar */}
            <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-border/50 bg-card/80">
              <div className="flex gap-1.5">
                <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-red-500/80" />
                <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-yellow-500/80" />
                <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-green-500/80" />
              </div>
              <div className="flex-1 text-center">
                <span className="text-[10px] sm:text-[11px] font-mono text-muted-foreground/70">GenofX Cloud OS</span>
              </div>
            </div>

            {/* Desktop area */}
            <div className="relative bg-gradient-to-br from-[#1a0533] via-[#0d0d1a] to-[#0a0a14] p-3 sm:p-4 md:p-5 min-h-[140px] sm:min-h-[160px] md:min-h-[200px]">
              {/* Taskbar */}
              <div className="flex items-center justify-between mb-3 px-2 py-1 rounded bg-black/40 border border-white/5">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 sm:w-4 sm:h-4 rounded bg-[#6e1af4]/60" />
                  <span className="text-[9px] sm:text-[10px] text-white/50 font-mono">Apps</span>
                </div>
                <span className="text-[9px] sm:text-[10px] text-white/40 font-mono">
                  {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              {/* App windows preview */}
              <div className="rounded-lg border border-white/10 bg-black/60 overflow-hidden shadow-lg max-w-[90%] sm:max-w-[85%]">
                <div className="flex items-center gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 bg-[#1a1a2e] border-b border-white/5">
                  <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-red-400/60" />
                  <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-yellow-400/60" />
                  <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-green-400/60" />
                  <span className="ml-2 text-[8px] sm:text-[9px] text-white/40 font-mono">Workspace</span>
                </div>
                <div className="p-2 sm:p-3 font-mono text-[10px] sm:text-[11px] md:text-xs leading-relaxed">
                  <div className="text-[#6e1af4]/80 mt-1">GenofX Cloud OS</div>
                  <div className="text-white/50 mt-0.5">Apps: 50+ ready to use</div>
                  <div className="text-white/50 mt-0.5">Storage: Auto-saved to cloud</div>
                  <div className="text-white/50 mt-0.5">Status: Ready</div>
                  <div className="flex items-center mt-1.5">
                    <span className="text-green-400/80">▶ Launch an app to get started</span>
                    <span className="ml-1 w-1.5 h-3.5 bg-white/70 animate-pulse inline-block" />
                  </div>
                </div>
              </div>
            </div>
          </div>
          {/* Monitor stand */}
          <div className="mx-auto w-12 sm:w-16 h-3 sm:h-4 bg-border/40 rounded-b-lg" />
          <div className="mx-auto w-20 sm:w-24 h-1 sm:h-1.5 bg-border/30 rounded-full" />
        </motion.div>
      </div>
    </section>
  );
};
