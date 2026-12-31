/**
 * GlobalEdgeMap — Interactive globe showing GenofX edge locations
 * Uses cobe (5KB WebGL globe library)
 * Shows dots at Cloudflare edge locations with connection arcs
 */
import { useEffect, useRef, useState } from "react";
import createGlobe from "cobe";

// Cloudflare edge locations (lat, lng) — comprehensive list representing 300+ PoPs
const EDGE_LOCATIONS = [
  // North America
  [40.7128, -74.0060], [34.0522, -118.2437], [41.8781, -87.6298], [29.7604, -95.3698], [45.5017, -73.5673], 
  [49.2827, -123.1207], [39.7392, -104.9903], [30.2672, -97.7431], [42.3601, -71.0589], [33.7490, -84.3880],

  // Latin America
  [-23.5505, -46.6333], [-34.6037, -58.3816], [19.4326, -99.1332], [-33.4489, -70.6693], [-12.0464, -77.0428], 
  [4.7110, -74.0721],

  // Africa
  [30.0444, 31.2357], [-26.2041, 28.0473], [-33.9249, 18.4241], [-1.2921, 36.8219], [6.5244, 3.3792],

  // Europe
  [51.5074, -0.1278], [48.8566, 2.3522], [52.5200, 13.4050], [41.9028, 12.4964], [55.7558, 37.6173], 
  [41.0082, 28.9784], [59.3293, 18.0686], [50.0755, 14.4378],

  // Middle East
  [25.2048, 55.2708], [24.7136, 46.6753], [25.2854, 51.5310],

  // Asia & Pakistan
  [32.0833, 72.6833], [33.6844, 73.0479], [24.8607, 67.0011], [31.5497, 74.3436], [28.6139, 77.2090], 
  [1.3521, 103.8198], [35.6762, 139.6503], [37.5665, 126.9780], [13.7563, 100.5018], [22.3193, 114.1694], 
  [31.2304, 121.4737], [23.1291, 113.2644],

  // Oceania
  [-33.8688, 151.2093], [-37.8136, 144.9631], [-36.8485, 174.7633],
];

export function GlobalEdgeMap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerInteracting = useRef<number | null>(null);
  const pointerInteractionMovement = useRef(0);
  const phi = useRef(0);
  const [rebuild, setRebuild] = useState(0);
  // The cobe globe runs a WebGL render loop forever once created. Only mount it while the section is
  // near the viewport, and tear it down when it leaves — it was costing every frame of the page.
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = canvasRef.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!canvasRef.current || !onScreen) return;

    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    // Measure the canvas's laid-out size. Inside the glass panel the first measurement can be 0
    // (panel padding/layout not settled yet), which is what squashed the globe into one corner —
    // so we fall back to the parent box and keep it current with a ResizeObserver.
    const measure = () => canvas.offsetWidth || canvas.parentElement?.clientWidth || 0;
    let width = measure();
    if (!width) return; // not laid out yet; onScreen re-run / RO will re-trigger
    const applySize = () => {
      width = measure();
      if (!width) return;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${width}px`;
    };
    applySize();
    const ro = new ResizeObserver(() => applySize());
    ro.observe(canvas);
    const onResize = () => applySize();
    window.addEventListener("resize", onResize);

    // Theme-aware palette (lumina is dark-by-default; light mode adds `.light`). Purple brand
    // tint — no green/cyan.
    const isLight = document.documentElement.classList.contains("light");
    const theme = isLight
      ? { dark: 0, diffuse: 1.1, mapBrightness: 7, baseColor: [0.85, 0.83, 0.92] as [number, number, number], glowColor: [0.95, 0.93, 1] as [number, number, number] }
      : { dark: 1, diffuse: 1.2, mapBrightness: 5, baseColor: [0.15, 0.1, 0.25] as [number, number, number], glowColor: [0.2, 0.1, 0.4] as [number, number, number] };

    const globe = createGlobe(canvas, {
      devicePixelRatio: dpr,
      width: Math.round(width * dpr),
      height: Math.round(width * dpr),
      phi: 0,
      theta: 0.25,
      dark: theme.dark,
      diffuse: theme.diffuse,
      mapSamples: 9000,
      mapBrightness: theme.mapBrightness,
      baseColor: theme.baseColor,
      markerColor: [0.43, 0.1, 0.96], // brand purple edge markers
      glowColor: theme.glowColor,
      markers: EDGE_LOCATIONS.map(([lat, lng]) => ({ location: [lat, lng], size: 0.03 })),
      onRender: (state) => {
        if (!pointerInteracting.current) phi.current += 0.003;
        state.phi = phi.current + pointerInteractionMovement.current;
        state.width = Math.round(width * dpr);
        state.height = Math.round(width * dpr);
      },
    });

    // Rebuild the globe when the theme flips (cobe can't recolor live).
    const mo = new MutationObserver(() => {
      const nowLight = document.documentElement.classList.contains("light");
      if (nowLight !== isLight) { globe.destroy(); window.removeEventListener("resize", onResize); setRebuild((n) => n + 1); }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      globe.destroy();
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      mo.disconnect();
    };
  }, [rebuild, onScreen]);

  return (
    <section className="py-24 px-6 section-divider">
      <div className="glass-panel max-w-5xl mx-auto">
        <div className="text-center mb-12">
          <p className="text-xs font-mono text-accent/80 uppercase  mb-3">Global Edge Network</p>
          <h2 className="text-3xl md:text-4xl font-display font-semibold">Deployed everywhere. Latency nowhere.</h2>
          <p className="mt-3 text-muted-foreground max-w-lg mx-auto">Pages are served from Cloudflare’s global network. Functions run on AWS Lambda in us-east-1 today, so latency depends on where your users are.</p>
        </div>
        <div className="flex justify-center">
          <div className="relative w-full max-w-[400px] aspect-square mx-auto">
            <canvas
              ref={canvasRef}
              className="w-full h-full cursor-grab active:cursor-grabbing block"
              onPointerDown={(e) => {
                pointerInteracting.current = e.clientX - pointerInteractionMovement.current;
                canvasRef.current!.style.cursor = "grabbing";
              }}
              onPointerUp={() => {
                pointerInteracting.current = null;
                canvasRef.current!.style.cursor = "grab";
              }}
              onPointerOut={() => {
                pointerInteracting.current = null;
                canvasRef.current!.style.cursor = "grab";
              }}
              onMouseMove={(e) => {
                if (pointerInteracting.current !== null) {
                  const delta = e.clientX - pointerInteracting.current;
                  pointerInteractionMovement.current = delta / 200;
                }
              }}
            />
            {/* Edge count badge */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-card/80 border border-border/50 backdrop-blur-sm">
              <span className="text-xs font-mono text-accent">300+ edge locations</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
