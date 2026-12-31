import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowUpRight01Icon as ArrowUpRight,
  TerminalIcon as Terminal,
  CpuIcon as Cpu,
  Tick02Icon as Check,
  Copy01Icon as Copy,
} from '@hugeicons/core-free-icons';

export function ToolsGrid() {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(id);
    window.setTimeout(() => setCopied(c => (c === id ? null : c)), 1500);
  };

  const tools = [
    {
      id: 'cli',
      title: 'GenofX CLI',
      description: 'AWS CLI-style command line tool for managing your GenofX resources',
      features: [
        'Authenticate with MCP tokens',
        'Manage functions, pages, hosting',
        'View logs and metrics',
        'Switch between workspaces',
      ],
      icon: Terminal,
      ctaText: 'Install CLI',
      ctaLink: '/cli',
      installCommand: 'curl -sSL https://genofx.com/cli/install | bash',
      note: 'Zero configuration',
    },
    {
      id: 'mcp',
      title: 'MCP Integration',
      description: 'Model Context Protocol integration for AI agents to control your infrastructure',
      features: [
        'AI agents can deploy and manage resources',
        'Standardized JSON-RPC interface',
        'Works with Claude, Cursor, and other MCP clients',
        'Real-time tool calling',
      ],
      icon: Cpu,
      ctaText: 'View MCP Docs',
      ctaLink: '/mcp',
      installCommand: 'Add "genofx" server to your MCP config',
      note: 'AI-native interface',
    },
  ];

  return (
    <section className="has-scene-bg py-24 px-6 section-divider">
        <div className="scene-bg" aria-hidden><img src="/scene/bridge.svg" alt="" /></div>
      <div className="glass-panel max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <p className="text-xs font-mono text-accent/80 mb-3">Developer tools</p>
          <h2 className="text-3xl md:text-4xl font-display font-semibold">Extend GenofX with our tools</h2>
          <p className="mt-3 text-muted-foreground max-w-xl mx-auto">
            Command-line interface and MCP integration for seamless development workflows
          </p>
        </div>

        {/* Two-card grid — minimal, single accent, hairline rings */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {tools.map((tool, index) => (
            <motion.div
              key={tool.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: index * 0.08 }}
              className="group relative rounded-2xl ring-1 ring-border/60 bg-card/30 hover:bg-card/50 overflow-hidden"
            >
              <div className="p-8">
                {/* Header */}
                <div className="flex items-start justify-between mb-6">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl ring-1 ring-border/60 bg-background/40 text-accent shrink-0">
                      <HugeiconsIcon icon={tool.icon} className="w-5 h-5" />
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold">{tool.title}</h3>
                      <p className="text-sm text-muted-foreground mt-1">{tool.description}</p>
                    </div>
                  </div>
                  <HugeiconsIcon icon={ArrowUpRight} className="w-5 h-5 text-muted-foreground shrink-0" />
                </div>

                {/* Features */}
                <ul className="space-y-3 mb-8">
                  {tool.features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm">
                      <span className="h-lh flex items-center text-accent shrink-0">
                        <HugeiconsIcon icon={Check} className="w-4 h-4" />
                      </span>
                      <span className="text-foreground/80">{feature}</span>
                    </li>
                  ))}
                </ul>

                {/* Install command */}
                <div className="mb-8">
                  <p className="text-xs font-mono text-muted-foreground mb-2">Install with:</p>
                  <div className="relative">
                    <code className="block font-mono text-[0.9em] bg-background/50 ring-1 ring-border/50 rounded-lg px-4 py-3 pr-20 overflow-x-auto whitespace-nowrap">
                      {tool.installCommand}
                    </code>
                    <button
                      type="button"
                      aria-label="Copy install command"
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md ring-1 ring-border/60 bg-card/60 hover:bg-card text-foreground/80"
                      onClick={() => copy(tool.id, tool.installCommand)}
                    >
                      <HugeiconsIcon icon={copied === tool.id ? Check : Copy} className={`w-3.5 h-3.5 ${copied === tool.id ? 'text-accent' : ''}`} />
                      {copied === tool.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {/* CTA */}
                <div className="flex items-center justify-between">
                  <a
                    href={tool.ctaLink}
                    className="px-5 py-2.5 rounded-lg bg-foreground text-background font-medium text-sm hover:bg-foreground/90"
                  >
                    {tool.ctaText}
                  </a>
                  <span className="text-xs text-muted-foreground">{tool.note}</span>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Stats below the cards — honest numbers */}
        <motion.div
          className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-6 text-center"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
        >
          <div className="p-6 rounded-xl ring-1 ring-border/60 bg-card/20">
            <p className="text-3xl font-semibold font-display text-accent mb-2">1s</p>
            <p className="text-sm font-medium">Install time</p>
            <p className="text-xs text-muted-foreground mt-1">Single curl command, zero configuration</p>
          </div>
          <div className="p-6 rounded-xl ring-1 ring-border/60 bg-card/20">
            <p className="text-3xl font-semibold font-display text-accent mb-2">100%</p>
            <p className="text-sm font-medium">API coverage</p>
            <p className="text-xs text-muted-foreground mt-1">Everything you can do in the dashboard</p>
          </div>
          <div className="p-6 rounded-xl ring-1 ring-border/60 bg-card/20">
            <p className="text-3xl font-semibold font-display text-accent mb-2">JSON-RPC</p>
            <p className="text-sm font-medium">Works with Claude &amp; Cursor</p>
            <p className="text-xs text-muted-foreground mt-1">Standard MCP interface, any compatible client</p>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
