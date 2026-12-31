import { useEffect, useRef, useCallback, CSSProperties, ReactNode } from 'react';

interface ElectricBorderProps {
  children?: ReactNode;
  color?: string;
  speed?: number;
  chaos?: number;
  borderRadius?: number;
  className?: string;
  style?: CSSProperties;
}

export function ElectricBorder({ children, color = '#6e1af4', speed = 1.4, chaos = 0.17, borderRadius = 16, className, style }: ElectricBorderProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<number | null>(null);
  const timeRef = useRef(0);
  const lastFrameRef = useRef(0);

  const noise = useCallback((x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const fx = x - i, fy = y - j;
    const r = (n: number) => (Math.sin(n * 12.9898) * 43758.5453) % 1;
    const a = r(i + j * 57), b = r(i + 1 + j * 57), c = r(i + (j + 1) * 57), d = r(i + 1 + (j + 1) * 57);
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const offset = 40;
    const resize = () => {
      const r = container.getBoundingClientRect();
      const w = r.width + offset * 2, h = r.height + offset * 2;
      const dpr = Math.min(devicePixelRatio, 2);
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.scale(dpr, dpr);
      return { w, h };
    };
    let { w, h } = resize();

    const draw = (t: number) => {
      const dt = (t - lastFrameRef.current) / 1000;
      timeRef.current += dt * speed;
      lastFrameRef.current = t;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const dpr = Math.min(devicePixelRatio, 2);
      ctx.scale(dpr, dpr);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const bw = w - offset * 2, bh = h - offset * 2;
      const perimeter = 2 * (bw + bh);
      const samples = Math.floor(perimeter / 3);
      for (let i = 0; i <= samples; i++) {
        const p = i / samples;
        const dist = p * perimeter;
        let px: number, py: number;
        if (dist < bw) { px = offset + dist; py = offset; }
        else if (dist < bw + bh) { px = offset + bw; py = offset + (dist - bw); }
        else if (dist < 2 * bw + bh) { px = offset + bw - (dist - bw - bh); py = offset + bh; }
        else { px = offset; py = offset + bh - (dist - 2 * bw - bh); }
        const n = noise(p * 8 + timeRef.current * 0.5, timeRef.current * 0.3) * chaos * 30;
        if (i === 0) ctx.moveTo(px + n, py + n);
        else ctx.lineTo(px + n, py + n);
      }
      ctx.closePath();
      ctx.stroke();
      animRef.current = requestAnimationFrame(draw);
    };

    const ro = new ResizeObserver(() => { const s = resize(); w = s.w; h = s.h; });
    ro.observe(container);
    animRef.current = requestAnimationFrame(draw);
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); ro.disconnect(); };
  }, [color, speed, chaos, noise]);

  return (
    <div ref={containerRef} className={`relative overflow-visible isolate ${className ?? ''}`} style={{ borderRadius, ...style }}>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[2]">
        <canvas ref={canvasRef} className="block" />
      </div>
      <div className="absolute inset-0 rounded-[inherit] pointer-events-none z-0">
        <div className="absolute inset-0 rounded-[inherit]" style={{ border: `1px solid ${color}60`, filter: 'blur(2px)' }} />
        <div className="absolute inset-0 rounded-[inherit] -z-[1] scale-105 opacity-20" style={{ filter: 'blur(20px)', background: `linear-gradient(-30deg, ${color}, transparent, ${color})` }} />
      </div>
      <div className="relative rounded-[inherit] z-[1]">{children}</div>
    </div>
  );
}
