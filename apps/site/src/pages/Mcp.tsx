import React from 'react';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { SEO } from '@/components/SEO';
import { ScrollBlur } from '@/components/ScrollBlur';
import { McpCliPill } from '@/components/McpCliPill';
import { 
  Cpu, 
  Brain, 
  Code, 
  Shield, 
  Zap, 
  Globe,
  MessageSquare,
  Database,
  Server,
  Terminal,
  ChevronRight,
  CheckCircle2
} from 'lucide-react';
import { motion } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  RobotIcon as ClaudeIcon,
  CursorMagicSelection01Icon as CursorIcon,
  ComputerIcon as WindsurfIcon,
  PlugSocketIcon as GenericClientIcon,
  Tick02Icon as CheckMark,
  SentIcon as SendIcon,
} from '@hugeicons/core-free-icons';

export default function McpPage() {
  const tools = [
    {
      name: 'functions_list',
      description: 'List all serverless functions',
      parameters: '[limit: number]',
      returns: 'Array of function objects'
    },
    {
      name: 'functions_create',
      description: 'Create a new serverless function',
      parameters: 'name: string, code: string, runtime: string',
      returns: 'Function object with ID'
    },
    {
      name: 'functions_invoke',
      description: 'Invoke a function',
      parameters: 'id: string, payload?: any',
      returns: 'Function response'
    },
    {
      name: 'pages_list',
      description: 'List all static sites',
      parameters: '[limit: number]',
      returns: 'Array of page objects'
    },
    {
      name: 'pages_deploy',
      description: 'Deploy a directory as static site',
      parameters: 'path: string, name?: string',
      returns: 'Deployment result'
    },
    {
      name: 'hosting_list',
      description: 'List all hosted applications',
      parameters: '[limit: number]',
      returns: 'Array of application objects'
    },
    {
      name: 'hosting_create',
      description: 'Create a new hosted application',
      parameters: 'name: string, source: string',
      returns: 'Application object'
    },
  ];

  const benefits = [
    {
      icon: <Brain className="w-5 h-5" />,
      title: 'AI-Native',
      description: 'Designed for AI agents to understand and use naturally'
    },
    {
      icon: <Shield className="w-5 h-5" />,
      title: 'Secure',
      description: 'Token-based authentication with workspace isolation'
    },
    {
      icon: <Code className="w-5 h-5" />,
      title: 'Standards-Based',
      description: 'JSON-RPC 2.0 compliant, works with any MCP client'
    },
    {
      icon: <Zap className="w-5 h-5" />,
      title: 'Real-Time',
      description: 'Live tool calling with immediate feedback'
    }
  ];

  const clients = [
    { name: 'Claude Desktop', icon: ClaudeIcon, status: 'Fully supported' },
    { name: 'Cursor', icon: CursorIcon, status: 'Fully supported' },
    { name: 'Windsurf', icon: WindsurfIcon, status: 'Fully supported' },
    { name: 'Any MCP client', icon: GenericClientIcon, status: 'Compatible' },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SEO
        title="GenofX MCP Integration"
        description="Model Context Protocol integration for AI agents to control GenofX infrastructure. Standardized JSON-RPC interface for deploying and managing resources."
        keywords={["mcp", "model context protocol", "ai agents", "claude desktop", "cursor", "json-rpc", "ai infrastructure"]}
        canonical="https://genofx.com/mcp"
      />

      <Navbar />

      <ScrollBlur>
        {/* Hero */}
        <section className="pt-32 pb-20 px-6">
          <div className="glass-panel max-w-4xl mx-auto text-center">
            <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-accent/10 border border-accent/20 mb-6">
              <Cpu className="w-4 h-4" />
              <span className="text-sm font-medium">Model Context Protocol</span>
            </div>
            <h1 className="text-4xl md:text-6xl font-display font-semibold mb-6">
              AI Agents Control Your Infrastructure
            </h1>
            <p className="text-xl text-muted-foreground mb-8 max-w-2xl mx-auto">
              Standardized JSON-RPC interface that lets AI agents deploy, manage, 
              and monitor your GenofX resources autonomously.
            </p>
            <div className="flex justify-center mb-10">
              <McpCliPill />
            </div>
            
            {/* Config example */}
            <div className="max-w-2xl mx-auto mb-12">
              <div className="bg-card/50 border border-border rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-mono text-muted-foreground">MCP config:</span>
                  <button 
                    className="text-xs px-3 py-1 bg-accent/10 border border-accent/20 rounded-md hover:bg-accent/20"
                    onClick={() => navigator.clipboard.writeText(JSON.stringify({
                      "mcpServers": {
                        "genofx": {
                          "command": "npx",
                          "args": ["-y", "@genofx/mcp-server"],
                          "env": {
                            "GENOFX_API_TOKEN": "${GENOFX_API_TOKEN}"
                          }
                        }
                      }
                    }, null, 2))}
                  >
                    Copy
                  </button>
                </div>
                <pre className="block font-mono text-sm bg-background/50 rounded-lg px-4 py-3 overflow-x-auto whitespace-pre">
{`{
  "mcpServers": {
    "genofx": {
      "command": "npx",
      "args": ["-y", "@genofx/mcp-server"],
      "env": {
        "GENOFX_API_TOKEN": "\${GENOFX_API_TOKEN}"
      }
    }
  }
}`}</pre>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <a 
                href="#tools" 
                className="px-6 py-3 bg-white text-black font-medium rounded-xl hover:bg-white/90 transition-colors"
              >
                View Available Tools
              </a>
              <a 
                href="/docs" 
                className="px-6 py-3 border border-border hover:border-accent/40 text-foreground/80 hover:text-foreground rounded-xl transition-colors"
              >
                Integration Guide
              </a>
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Benefits */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Why MCP Integration?
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {benefits.map((benefit, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="p-6 rounded-xl border border-border/30 bg-card/20 hover:bg-card/30 transition-colors"
                >
                  <div className="w-12 h-12 rounded-lg bg-accent/10 flex items-center justify-center mb-4">
                    {benefit.icon}
                  </div>
                  <h3 className="text-base font-semibold mb-2">{benefit.title}</h3>
                  <p className="text-sm text-muted-foreground">{benefit.description}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Supported Clients */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30 bg-card/5">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Works with Your Favorite AI Tools
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {clients.map((client, index) => (
                <motion.div
                  key={client.name}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="p-6 rounded-xl border border-border/30 bg-card/20 text-center"
                >
                  <div className="w-11 h-11 rounded-lg ring-1 ring-border/60 bg-background/40 text-accent flex items-center justify-center mx-auto mb-3">
                    <HugeiconsIcon icon={client.icon} className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-semibold mb-2">{client.name}</h3>
                  <p className="text-sm text-muted-foreground inline-flex items-center gap-1.5">
                    <HugeiconsIcon icon={CheckMark} className="w-3.5 h-3.5 text-accent" />
                    {client.status}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Tool Reference */}
      <ScrollBlur>
        <section id="tools" className="py-20 px-6 border-t border-border/30">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Available Tools
            </h2>
            <div className="overflow-hidden border border-border/30 rounded-xl">
              <div className="grid grid-cols-1 lg:grid-cols-2">
                {/* Left column - Functions */}
                <div className="border-b lg:border-b-0 lg:border-r border-border/30">
                  <div className="p-6 border-b border-border/30 bg-card/30">
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      <Code className="w-5 h-5" />
                      Functions
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Serverless functions with instant HTTPS endpoints
                    </p>
                  </div>
                  <div className="p-6 space-y-4">
                    {tools.filter(t => t.name.startsWith('functions_')).map((tool, index) => (
                      <motion.div
                        key={tool.name}
                        initial={{ opacity: 0, x: -20 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: index * 0.05 }}
                        className="p-4 rounded-lg border border-border/20 bg-card/10"
                      >
                        <div className="flex items-start justify-between mb-2">
                          <code className="text-sm font-mono text-accent">{tool.name}</code>
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <p className="text-sm text-muted-foreground mb-2">{tool.description}</p>
                        <div className="flex flex-wrap gap-2">
                          <span className="text-xs px-2 py-1 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            params: {tool.parameters}
                          </span>
                          <span className="text-xs px-2 py-1 rounded bg-green-500/10 text-green-400 border border-green-500/20">
                            returns: {tool.returns}
                          </span>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </div>

                {/* Right column - Pages & Hosting */}
                <div>
                  <div className="p-6 border-b border-border/30 bg-card/30">
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      <Globe className="w-5 h-5" />
                      Pages & Hosting
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Static sites and hosted applications
                    </p>
                  </div>
                  <div className="p-6 space-y-4">
                    {tools.filter(t => t.name.startsWith('pages_') || t.name.startsWith('hosting_')).map((tool, index) => (
                      <motion.div
                        key={tool.name}
                        initial={{ opacity: 0, x: 20 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true }}
                        transition={{ delay: index * 0.05 }}
                        className="p-4 rounded-lg border border-border/20 bg-card/10"
                      >
                        <div className="flex items-start justify-between mb-2">
                          <code className="text-sm font-mono text-accent">{tool.name}</code>
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <p className="text-sm text-muted-foreground mb-2">{tool.description}</p>
                        <div className="flex flex-wrap gap-2">
                          <span className="text-xs px-2 py-1 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                            params: {tool.parameters}
                          </span>
                          <span className="text-xs px-2 py-1 rounded bg-green-500/10 text-green-400 border border-green-500/20">
                            returns: {tool.returns}
                          </span>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Usage Example */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30 bg-card/5">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              How AI Agents Use It
            </h2>
            
            <div className="space-y-8">
              {/* Conversation */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="rounded-xl border border-border/40 bg-card/20 overflow-hidden"
              >
                <div className="p-6 border-b border-border/30 bg-card/30">
                  <h3 className="font-semibold">AI Agent Conversation</h3>
                </div>
                <div className="p-6 space-y-4">
                  {/* User */}
                  <div className="flex gap-3">
                    <div className="h-8 w-8 rounded-full bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-sm flex-shrink-0">U</div>
                    <div className="flex-1">
                      <div className="bg-muted/20 rounded-lg px-4 py-3">
                        <p className="text-sm">Deploy a URL shortener service with analytics</p>
                      </div>
                    </div>
                  </div>
                  
                  {/* Agent thinking */}
                  <div className="flex gap-3">
                    <div className="h-8 w-8 rounded-full bg-accent/20 border border-accent/30 flex items-center justify-center text-sm flex-shrink-0">AI</div>
                    <div className="flex-1">
                      <div className="space-y-2">
                        <div className="text-xs text-muted-foreground italic">Thinking: Need to create function, database collection, and analytics endpoint...</div>
                        
                        {/* Tool calls */}
                        <div className="space-y-2 ml-4">
                          <div className="text-xs px-3 py-2 rounded bg-blue-500/5 border border-blue-500/20">
                            <span className="text-blue-400 inline-flex items-center gap-1.5">
                              <HugeiconsIcon icon={SendIcon} className="w-3.5 h-3.5" /> Calling
                            </span> functions_create
                            <code className="block mt-1 text-[11px] font-mono opacity-80">
                              name: "url-shortener", code: "...", runtime: "javascript"
                            </code>
                          </div>
                          <div className="text-xs px-3 py-2 rounded bg-green-500/5 border border-green-500/20">
                            <span className="text-green-400 inline-flex items-center gap-1.5">
                              <HugeiconsIcon icon={CheckMark} className="w-3.5 h-3.5" /> Result
                            </span> Function created: https://url-shortener.genofx.app
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* JSON-RPC Example */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="rounded-xl border border-border/40 bg-card/20 overflow-hidden"
              >
                <div className="p-6 border-b border-border/30 bg-card/30">
                  <h3 className="font-semibold">JSON-RPC Request/Response</h3>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <p className="text-sm font-medium mb-2 text-green-400">Request:</p>
                    <pre className="text-xs font-mono bg-background/50 rounded-lg p-4 overflow-x-auto whitespace-pre">
{`{
  "jsonrpc": "2.0",
  "id": "1",
  "method": "tools/call",
  "params": {
    "name": "functions_create",
    "arguments": {
      "name": "hello-world",
      "code": "export default...",
      "runtime": "javascript"
    }
  }
}`}</pre>
                  </div>
                  <div>
                    <p className="text-sm font-medium mb-2 text-blue-400">Response:</p>
                    <pre className="text-xs font-mono bg-background/50 rounded-lg p-4 overflow-x-auto whitespace-pre">
{`{
  "jsonrpc": "2.0",
  "id": "1",
  "result": {
    "content": [{
      "type": "text",
      "text": "{\\"id\\":\\"func-123\\",\\"name\\":\\"hello-world\\",\\"url\\":\\"https://hello-world.genofx.app\\"}"
    }]
  }
}`}</pre>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* CTA */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30">
          <div className="glass-panel max-w-4xl mx-auto text-center">
            <h2 className="text-3xl md:text-4xl font-display font-semibold mb-6">
              Ready to empower your AI agents?
            </h2>
            <p className="text-muted-foreground text-lg mb-10 max-w-2xl mx-auto">
              Set up MCP integration and let AI agents deploy and manage your infrastructure.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <a 
                href="/docs/mcp-integration" 
                className="px-8 py-3.5 bg-white hover:bg-white/90 text-black font-medium rounded-xl transition-colors"
              >
                Setup Guide
              </a>
              <div className="flex items-center gap-3">
                <div className="h-px w-8 bg-border" />
                <span className="text-sm text-muted-foreground">or</span>
                <div className="h-px w-8 bg-border" />
              </div>
              <a 
                href="/cli" 
                className="px-8 py-3.5 border border-border hover:border-accent/40 text-foreground/80 hover:text-foreground rounded-xl transition-colors"
              >
                Try CLI First
              </a>
            </div>
          </div>
        </section>
      </ScrollBlur>

      <Footer />
    </div>
  );
}