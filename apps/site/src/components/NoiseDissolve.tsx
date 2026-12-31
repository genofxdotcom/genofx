/**
 * NoiseDissolve — FBM noise burn for section exits ("paper burning, never a
 * crossfade" — Thorgal pattern). A 4-octave value-noise texture is generated
 * once; as the section scrolls past, the noise layer fades IN over the content
 * while the content fades OUT through the noise — reading as if the section is
 * being eaten away by grain. Reduced-motion: plain fade.
 */
import { useEffect, useRef, useState } from "react";
import { motion, useScroll, useTransform, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

/** 2D value-noise FBM (4 octaves), rendered once to a data URL. */
function makeNoiseTexture(size = 128): string {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const ctx = c.getContext("2d")!;
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const G = 16;
  const grid: number[] = [];
  for (let i = 0; i < (G + 1) * (G + 1); i++) grid.push(rnd());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const at = (x: number, y: number) => grid[Math.min(G, Math.floor(y)) * (G + 1) + Math.min(G, Math.floor(x))];
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, amp = 0.5;
      let fx = (x / size) * G, fy = (y / size) * G;
      for (let o = 0; o < 4; o++) {
        const xi = Math.floor(fx), yi = Math.floor(fy);
        const tx = smooth(fx - xi), ty = smooth(fy - yi);
        const n = lerp(
          lerp(at(xi, yi), at(xi + 1, yi), tx),
          lerp(at(xi, yi + 1), at(xi + 1, yi + 1), tx),
          ty
        );
        v += n * amp;
        amp *= 0.5; fx *= 2; fy *= 2;
      }
      const p = (y * size + x) * 4;
      const b = Math.min(255, Math.max(0, v * 255));
      img.data[p] = img.data[p + 1] = img.data[p + 2] = b;
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function NoiseDissolve({
  children,
  className = "",
  color = "var(--background, #0a0a0a)",
}: {
  children: ReactNode;
  className?: string;
  color?: string; // the "ash" color the section burns into
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [noise, setNoise] = useState<string | null>(null);
  const reduce = useReducedMotion();

  useEffect(() => { if (!reduce) setNoise(makeNoiseTexture()); }, [reduce]);

  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  // As the section exits (last 35% of its scroll-through): content dissolves, noise rises
  const contentOpacity = useTransform(scrollYProgress, [0.65, 0.92], [1, 0]);
  const noiseOpacity = useTransform(scrollYProgress, [0.6, 0.9], [0, 1]);
  const contentScale = useTransform(scrollYProgress, [0.65, 0.95], [1, 0.96]);

  return (
    <div ref={ref} className={`relative ${className}`}>
      {reduce ? (
        children
      ) : (
        <>
          <motion.div style={{ opacity: contentOpacity, scale: contentScale }} className="will-change-transform">
            {children}
          </motion.div>
          {noise && (
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                opacity: noiseOpacity,
                backgroundImage: `url(${noise})`,
                backgroundRepeat: "repeat",
                backgroundSize: "128px",
                mixBlendMode: "multiply",
                filter: `invert(1) sepia(1) hue-rotate(180deg) saturate(0) brightness(0.2)`, // dark grain
                backgroundColor: color,
              }}
            />
          )}
        </>
      )}
    </div>
  );
}