import { useEffect, useState } from "react";

/** The three steps from "How it works", lit one after another. Purely visual: the text is the existing copy. */
const STEPS = [
  { n: "01", title: "Connect" },
  { n: "02", title: "Build" },
  { n: "03", title: "Ship" },
];

export function DeploySequence() {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = setInterval(() => setActive((a) => (a + 1) % (STEPS.length + 1)), 1400);
    return () => clearInterval(t);
  }, []);
  return (
    <ol className="flex flex-col gap-2 p-4 font-mono text-xs">
      {STEPS.map((s, i) => {
        const done = active > i || active === STEPS.length;
        const current = active === i;
        return (
          <li key={s.n} className="flex items-center gap-3">
            <span className={`h-2 w-2 rounded-full transition-colors duration-300 ${done ? "bg-[#D93A48]" : current ? "bg-[#C3A7FF]" : "bg-[#3a3a40]"}`} aria-hidden />
            <span className={`transition-colors duration-300 ${done || current ? "text-[#f4f4f5]" : "text-[#6b6b74]"}`}>{s.n} {s.title}</span>
          </li>
        );
      })}
    </ol>
  );
}
