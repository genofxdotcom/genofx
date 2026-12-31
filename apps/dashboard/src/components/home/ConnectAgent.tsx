/**
 * ConnectAgent — connect GenofX to the coding agent you already use (MCP), or install the CLI.
 * Agent logos are the same brand marks as the top-bar pill (simple-icons paths).
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon as Copy, CheckmarkCircle02Icon as Check, CommandLineIcon as Terminal } from "@hugeicons/core-free-icons";
import { AGENTS, BRAND_PATHS, GENOFX_AGENT_PROMPT, OPENCODE_GLYPH } from "@/components/McpCliPill";

function AgentMark({ agent }: { agent: (typeof AGENTS)[number] }) {
  if (agent.opencode) {
    return (
      <svg viewBox="0 0 512 512" className="h-7 w-7" aria-hidden>
        <rect width="512" height="512" rx="96" fill="#131010" />
        <path d={OPENCODE_GLYPH} fill="white" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden>
      <path d={BRAND_PATHS[agent.key]} fill={agent.color || "currentColor"} />
    </svg>
  );
}

export function ConnectAgent() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {}
  };

  return (
    <section aria-labelledby="connect-agent" className="grid gap-4 rounded-2xl bg-card/70 p-6 ring-1 ring-border/60 backdrop-blur-sm">
      <div className="grid gap-1">
        <h2 id="connect-agent" className="text-base font-semibold">Use GenofX from the agent you already work in</h2>
        <p className="text-sm text-muted-foreground">Copy the setup for your agent. It knows the GenofX tools, so it can deploy and check your apps without you explaining them.</p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
        {AGENTS.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => copy(a.key, GENOFX_AGENT_PROMPT)}
            className="group flex flex-col items-center gap-2 rounded-xl bg-background/60 px-3 py-4 ring-1 ring-border/60 hover:bg-muted/50"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-card ring-1 ring-border/60">
              <AgentMark agent={a} />
            </span>
            <span className="text-xs font-medium text-foreground/90">{a.name}</span>
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <HugeiconsIcon icon={copied === a.key ? Check : Copy} className="h-3 w-3" />
              {copied === a.key ? "Copied" : "Copy setup"}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-background/60 p-4 ring-1 ring-border/60 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-card ring-1 ring-border/60">
            <HugeiconsIcon icon={Terminal} className="h-4 w-4 text-foreground/80" />
          </span>
          <div className="grid gap-0.5">
            <p className="text-sm font-medium">CLI</p>
            <p className="text-xs text-muted-foreground">The genofx command for your terminal: list, create, deploy and delete functions, sites and apps.</p>
          </div>
        </div>
        <code className="shrink-0 select-all rounded-md bg-muted/60 px-2.5 py-1.5 font-mono text-xs text-foreground ring-1 ring-border/60">curl -sSL https://genofx.com/cli/install.sh | bash</code>
      </div>
    </section>
  );
}
