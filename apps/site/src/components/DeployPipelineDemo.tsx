/**
 * DeployPipelineDemo — the "Ship in three steps" demo. NOT a terminal.
 * A visual pipeline: code editor on the left (with a real file tree and component code),
 * a build progress bar in the middle that animates through real build steps,
 * and a browser window on the right showing the deployed page with the live URL.
 * The whole thing animates when scrolled into view, then holds its final state.
 */
import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

const BUILD_STEPS = [
  { label: "Installing dependencies", duration: 800 },
  { label: "Compiling components", duration: 600 },
  { label: "Optimizing bundle", duration: 500 },
  { label: "Uploading to edge", duration: 700 },
];

const FILE_CODE = `// signup-form.tsx
import { useState } from "react";

export function SignupForm() {
  const [email, setEmail] = useState("");
  return (
    <form onSubmit={() => fetch("/api/signup", {
      method: "POST",
      body: JSON.stringify({ email }),
    })}>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
      />
      <button type="submit">Join</button>
    </form>
  );
}`;


/** Scale-to-fit: renders a fixed design-width layout, scaled proportionally to the
 *  container — the demo keeps its exact aspect ratio no matter how small it gets. */
function useScaleToFit(designWidth: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / designWidth));
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, [designWidth]);
  return { ref, scale };
}
export function DeployPipelineDemo() {
  const reduce = useReducedMotion();
  const { ref: outerRef, scale } = useScaleToFit(960);
  const [activeStep, setActiveStep] = useState(reduce ? BUILD_STEPS.length : 0);
  const [deployed, setDeployed] = useState(reduce);

  useEffect(() => {
    if (reduce) return;
    const obs = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      obs.disconnect();
      let elapsed = 400;
      BUILD_STEPS.forEach((step, i) => {
        setTimeout(() => setActiveStep(i + 1), elapsed);
        elapsed += step.duration;
      });
      setTimeout(() => setDeployed(true), elapsed + 200);
    }, { threshold: 0.3 });
    if (outerRef.current) obs.observe(outerRef.current);
    return () => obs.disconnect();
  }, [reduce]);

  const progress = activeStep / BUILD_STEPS.length;

  return (
    <div ref={outerRef} className="w-full">
      <div style={{ height: 460 * scale }} className="relative w-full overflow-hidden rounded-xl border border-white/[0.06] bg-black">
        <div
          style={{ width: 960, height: 460, transform: `scale(${scale})`, transformOrigin: "top left" }}
          className="absolute top-0 left-0 grid grid-cols-[1fr_auto_1fr] gap-4 items-stretch px-4 py-4"
        >
      {/* LEFT: code editor */}
      <div className="rounded-lg border border-white/[0.06] bg-[#0a0a0d] overflow-hidden flex flex-col">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-white/[0.04] shrink-0">
          <span className="text-[10px] font-mono text-muted-foreground">src/components/</span>
          <span className="text-[10px] font-mono text-foreground">signup-form.tsx</span>
        </div>
        <pre className="p-3 text-[10px] leading-4 font-mono text-foreground/80 overflow-hidden flex-1">
          <code>{FILE_CODE}</code>
        </pre>
      </div>

      {/* CENTER: build progress */}
      <div className="flex flex-col items-center justify-center gap-3 px-3">
        <div className="space-y-1.5">
          {BUILD_STEPS.map((step, i) => (
            <div key={i} className="flex items-center gap-2 text-[10px]">
              <span className={`h-1.5 w-1.5 rounded-full ${i < activeStep ? "bg-green-500" : i === activeStep ? "bg-amber-400 animate-pulse" : "bg-border"}`} />
              <span className={i < activeStep ? "text-foreground/80" : i === activeStep ? "text-amber-300/90" : "text-muted-foreground/60"}>{step.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* RIGHT: deployed page */}
      <div className="rounded-lg border border-white/[0.06] bg-[#0a0a0d] overflow-hidden flex flex-col">
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.04] shrink-0">
          <span className="h-2 w-2 rounded-full bg-green-500/70" />
          <span className="text-[10px] font-mono text-muted-foreground">landing.genofx.page</span>
        </div>
        <div className={`p-4 flex-1 transition-opacity duration-700 ${deployed ? "opacity-100" : "opacity-30"}`}>
          <div className="rounded-lg bg-[#0d0d12] border border-white/[0.05] p-4 h-full flex flex-col justify-center">
            <p className="text-[13px] font-semibold text-foreground">Join the waitlist</p>
            <p className="text-[10px] text-muted-foreground mt-1">Be first to deploy something great.</p>
            <div className="mt-3 flex gap-2">
              <div className="flex-1 h-8 rounded-md border border-white/[0.08] bg-black/60 px-2.5 flex items-center text-[10px] text-muted-foreground/60">you@example.com</div>
              <div className="h-8 px-3.5 rounded-md bg-accent/90 text-black text-[10px] font-semibold flex items-center">Join</div>
            </div>
          </div>
        </div>
      </div>
        </div>
      </div>
      <p className="mt-3 text-center text-[11px] text-muted-foreground/70">Illustration. Real build time depends on your project and is shown per deploy.</p>
    </div>
  );
}