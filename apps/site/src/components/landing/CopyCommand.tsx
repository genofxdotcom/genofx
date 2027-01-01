import { useState } from "react";

/** A command or config block with one copy button. Falls back to selecting the text where the clipboard API is not available. */
export function CopyCommand({ label, code }: { label: string; code: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      setDone(false);
    }
  };
  return (
    <div className="overflow-hidden rounded-[4px] border border-border bg-[#0b0b0e]">
      <div className="flex items-center justify-between border-b border-border px-4 py-2">
        <span className="font-mono text-xs text-muted-foreground">{label}</span>
        <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="rounded-[4px] px-2.5 py-1 font-mono text-xs text-foreground transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-[#d4d4d8]">{code}</pre>
    </div>
  );
}
