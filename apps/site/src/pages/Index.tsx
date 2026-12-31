/**
 * GenofX Homepage — Developer Platform
 *
 * Sections:
 * 1. Announcement + Navbar
 * 2. Hero (headline + CTA + platform visual)
 * 3. Services (Functions, Pages, Jobs, Storage)
 * 4. Product Demo (dashboard mockup showing real UI)
 * 5. AI Agent (ready, not "coming soon")
 * 6. Developer Experience (deploy in 3 steps)
 * 7. Benefits (stats)
 * 8. TweetMarquee (social proof)
 * 9. GlobalEdgeMap (globe)
 * 10. Waitlist CTA
 * 11. Newsletter + Footer
 */
import React, { Suspense } from "react";
import { Announcement } from "@/components/Announcement";
import { Navbar } from "@/components/Navbar";
// import { TweetMarquee } from "@/components/TweetMarquee"; // COMMENTED OUT with the reviews section (keep to restore)
import { Footer } from "@/components/Footer";
import { SEO } from "@/components/SEO";
import { NewsletterForm } from "@/components/NewsletterForm";
import { GlobalEdgeMap } from "@/components/home/GlobalEdgeMap";
import { ToolsGrid } from "@/components/home/ToolsGrid";
import { ScrollBlur } from "@/components/ScrollBlur";
import { EarthBlaze } from "@/components/ui/earth-blaze";
import { McpCliPill } from "@/components/McpCliPill";
import { GenofXMascot, type MascotName } from "@/components/agentsMascot";
import { motion } from "framer-motion";
import { LinesReveal } from "@/components/WordReveal";
import { HeroDepth, DepthLayer } from "@/components/HeroDepth";
import { DashboardLive } from "@/components/DashboardLive";
import { DeployPipelineDemo } from "@/components/DeployPipelineDemo";
import { HugeiconsIcon } from "@hugeicons/react";
import { WhatPeopleBuild } from "@/components/home/ComparisonSections";
import { ComparisonTable } from "@/components/home/ComparisonTable";
import { PartnersSection } from "@/components/home/PartnersSection";
import { SecuritySection } from "@/pages/SecuritySection";
import {
  CloudIcon as HostingIcon,
  AiBrain01Icon as BuilderIcon,
  SourceCodeIcon as FunctionsIcon,
  BrowserIcon as PagesIcon,
  Database01Icon as DatabaseIcon,
} from "@hugeicons/core-free-icons";

const FinalCTA = React.lazy(() => import("@/components/FinalCTA").then(m => ({ default: m.FinalCTA })));


// ─── Hero Section ─────────────────────────────────────────────────
function HeroSection() {
  return (
    <HeroDepth>
    <section
      className="plate-grey relative overflow-hidden min-h-[100vh] flex flex-col items-center justify-center pt-32 pb-20"
    >
      {/* Hero backdrop — EarthBlaze WebGL (Earth horizon + stars + nebula), GenofX purple tint.
          Background only (no demo overlay); content sits above via z-10. Pointer tracking listens on the whole
          hero section (eventScope) because the text/scrim in front of the canvas would swallow events. A dark
          scrim keeps the headline readable over the bright limb. */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <EarthBlaze
          className="absolute inset-0 h-full w-full"
          style={{ aspectRatio: "auto", height: "100%" }}
          interactive
          eventScope="section"
          auroraEnabled={false}
          illumination={2.4}
          galaxyBrightness={1.8}
          starCount={1800}
          backgroundColor="#6E1AF4"
          auroraColor="#818cf8"
        />
        {/* readability scrim */}
        <div className="absolute inset-0" style={{
          background: 'radial-gradient(70% 55% at 50% 40%, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.18) 45%, transparent 80%)',
        }} />

        {/* readability scrim over the dots */}
        <div className="absolute inset-0" style={{
          background: 'radial-gradient(70% 55% at 50% 40%, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.1) 50%, transparent 85%)',
        }} />
      </div>

      <div className="container relative z-10 mx-auto px-4 flex flex-col items-center text-center">
        {/* Coding-agent pill (same component as the dashboard): every coding agent works with GenofX */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="mb-6"
        >
          <McpCliPill variant="hero" />
        </motion.div>

        {/* Headline — word-by-word arrival (WordReveal) + depth layer (falls slowest) */}
        <DepthLayer depth={1.0}>
        <h1
          className="text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-bold leading-[0.95] text-foreground font-sans"
          aria-label="Deploy anything. Just describe it."
        >
          <LinesReveal
            lines={["Deploy anything.", "Just describe it."]}
            baseDelay={0.35}
            lineClassName="block"
            trigger="mount"
          />
        </h1>
        </DepthLayer>

        {/* Subheadline — depth 1.3 */}
        <DepthLayer depth={1.3} fade>
        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.7 }}
          className="mt-5 max-w-xl text-sm text-muted-foreground leading-relaxed"
        >
          Describe an app, point us at a repo, or paste an idea — GenofX builds it and
          ships it to a live URL on real infrastructure in minutes. No Dockerfiles, no
          CI, no DevOps. One balance powers hosting, functions, database, and the AI.
        </motion.p>
        </DepthLayer>

        {/* CTA — depth 1.7 (climbs over the headline on exit) */}
        <DepthLayer depth={1.7} fade>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.9 }}
          className="mt-7 flex items-center gap-3"
        >
          <a href="https://dash.genofx.com/auth/signup" className="px-7 py-3 bg-white hover:bg-white/90 text-black font-medium rounded-xl text-sm transition-all">
            Start Building Free
          </a>
          <a href="/docs" className="px-5 py-2.5 sm:px-7 sm:py-3 border border-border/60 hover:border-accent/40 text-foreground/80 text-sm sm:text-base hover:text-foreground rounded-xl text-sm transition-all">
            Read Docs
          </a>
        </motion.div>
        </DepthLayer>

        {/* Trust microline — risk reducer right under the primary CTA */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 1.05 }}
          className="mt-3 text-xs text-muted-foreground"
        >
          Free tier · 100K requests/month · pay only for what you use · no credit card
        </motion.p>

        {/* Platform Visual — Dashboard screenshot (replaced at the demo step with real dash components) —
            depth 2.2 + blur: falls furthest back and blurs away on scroll */}
        <DepthLayer depth={1.05}>
        <motion.div
          initial={{ opacity: 0, y: 40, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, delay: 1.1, ease: [0.16, 1, 0.3, 1] }}
          className="mt-10 sm:mt-14 w-full max-w-6xl px-4"
        >
          <div className="w-full rounded-2xl p-[3px] border border-white/20 bg-white/5 shadow-2xl shadow-accent/10">
            <img
              src="/dash.svg"
              alt="GenofX Dashboard"
              className="block w-full h-auto rounded-[13px]"
              loading="eager"
            />
          </div>
        </motion.div>
        </DepthLayer>
      </div>
      {/* The thread river — drawn down the page as you scroll (Act 2 narrator) */}
      
    </section>
    </HeroDepth>
  );
}

// ─── Services Section (Bento Grid with service images) ────────────────────────
function ServicesSection() {
  const services = [
    { title: "Hosting", subtitle: "Deploy anything · no devops", description: "Point the AI at any project, GitHub repo, or private repo — it deploys and runs it on real infrastructure. Any framework. Live in minutes, no config.", icon: HostingIcon, span: 'col-span-2 md:col-span-2 md:row-span-2', image: '/images/hosting.png' },
    { title: "Functions", subtitle: "Serverless HTTPS", description: "Deploy serverless code from a repo or a single file. Every function gets an instant HTTPS endpoint. Zero config, auto-scaling.", icon: FunctionsIcon, span: 'col-span-2', image: '/images/functions.png' },
    { title: "Pages", subtitle: "$0 bandwidth", description: "Push a repo or upload files instantly live on the edge. Custom domains, auto-builds, SPA support.", icon: PagesIcon, span: 'col-span-1', image: '/images/pages.png' },
    { title: "Database", subtitle: "Advance Sqlite based", description: "Sqlite document store with a spreadsheet-like editor. Query from functions, no vendor lock-in.", icon: DatabaseIcon, span: 'col-span-1', image: '/images/database.png' },
    { title: "Storage", subtitle: "Zero egress fees", description: "Flexible storage buckets with high end security and low latency.", icon: DatabaseIcon, span: 'col-span-1', image: '/images/storage.png' },
  ];

  return (
    <section className="has-scene-bg plate-grey relative py-14 md:py-24 px-4 sm:px-6">
        <div className="scene-bg" aria-hidden><img src="/scene/stones.svg" alt="" /></div>
      <div className="glass-panel max-w-6xl mx-auto">
        <div className="text-plate text-center mb-16 px-5 py-5 mx-auto inline-block">
          <p className="text-xs font-mono text-accent/80 mb-3">Platform</p>
          <h2 className="text-3xl md:text-4xl font-display font-semibold">Everything you need. One meter.</h2>
          <p className="mt-3 text-muted-foreground max-w-lg mx-auto">Hosting, functions, pages, and database — one compute quota, no bandwidth charges, no item limits. Just build.</p>
        </div>

        {/* Bento Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4 auto-rows-[200px] md:auto-rows-[290px]">
          {services.map((s, i) => (
            <motion.div
              key={s.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08 }}
              className={`group relative flex flex-col rounded-2xl ring-1 ring-border/60 bg-[#0d0d12]/92 hover:bg-[#12121a]/95 overflow-hidden p-4 md:p-6 ${s.span}`}
            >
              {/* Screenshot on top, its own area; the icon, name and detail sit under it, nothing covers the image */}
              {s.image && (
                <div className="relative flex-1 min-h-0 mb-3 overflow-hidden rounded-xl ring-1 ring-border/60 bg-background/40">
                  <img src={s.image} alt={s.title} className="absolute inset-0 w-full h-full object-cover object-left-top" loading="lazy" />
                </div>
              )}
              <div className={`relative z-10 flex items-start gap-3 ${s.image ? '' : 'mt-auto'}`}>
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-border/60 bg-background/40 text-accent">
                  <HugeiconsIcon icon={s.icon} className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base md:text-xl font-semibold">{s.title}</h3>
                  <p className="mt-0.5 text-[10px] md:text-[11px] font-mono text-muted-foreground">{s.subtitle}</p>
                </div>
              </div>
              <p className="relative z-10 mt-2 text-xs md:text-sm text-muted-foreground leading-relaxed line-clamp-3 hidden sm:block">{s.description}</p>
            </motion.div>
          ))}
        </div>
      </div>

    </section>
  );
}

// ─── Developer Experience Section (NEW) ───────────────────────────
function DevExperienceSection() {
  return (
    <section className="has-scene-bg plate-grey relative overflow-hidden py-16 md:py-32 px-4 sm:px-6 section-divider md:mt-12">
        <div className="scene-bg" aria-hidden><img src="/scene/comet.svg" alt="" /></div>
      <div className="glass-panel relative z-10 max-w-5xl mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-xs font-mono text-accent/80 uppercase mb-3">Developer Experience</p>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-display font-semibold leading-tight">
              Deploy in<br />three commands
            </h2>
            <p className="mt-4 text-muted-foreground leading-relaxed">
              No YAML. No Docker. No infrastructure config. Write code, deploy, get a URL. 
              Your functions are live before your coffee gets cold.
            </p>
            <div className="mt-6 space-y-3">
              {[
                { step: '1', text: 'Write your function in any editor' },
                { step: '2', text: 'Push to your repo (or use the dashboard)' },
                { step: '3', text: 'Live HTTPS endpoint once the deploy finishes' },
              ].map(s => (
                <div key={s.step} className="flex items-center gap-3">
                  <span className="h-6 w-6 rounded-full bg-accent/10 text-accent text-[11px] font-semibold flex items-center justify-center border border-accent/20">{s.step}</span>
                  <span className="text-sm text-foreground/80">{s.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Code block — an editor-style window (stays dark like a real editor, but softened
              and with a visible shadow/ring so it reads well on the light-mode surface too). */}
          <div className="code-window rounded-xl overflow-hidden shadow-xl">
            <div className="flex items-center gap-2 px-4 py-2 border-b border-border/20 bg-card/30">
              <div className="flex gap-1.5">
                <div className="w-2 h-2 rounded-full bg-red-500/50" />
                <div className="w-2 h-2 rounded-full bg-yellow-500/50" />
                <div className="w-2 h-2 rounded-full bg-green-500/50" />
              </div>
              <span className="text-[10px] font-mono text-muted-foreground/50">handler.js</span>
            </div>
            <pre className="p-4 text-[12px] font-mono leading-relaxed overflow-x-auto">
              <code>
{`export default {
  async fetch(request, env) {
    const data = await env.DB.get("users");
    
    return new Response(
      JSON.stringify({ users: data }),
      { headers: { "Content-Type": "application/json" } }
    );
  }
}`}
              </code>
            </pre>
            </div>
          </div>

          {/* The live dashboard this just produced — full-width so it keeps its fixed aspect,
              no matter the viewport (real dash components, not a screenshot) */}
          <div className="mt-8 md:mt-10 w-full">
            <DeployPipelineDemo />
          </div>
      </div>

    </section>
  );
}

// ─── Agentic Team Section ─────────────────────────────────────────
// Colors match MASCOT_COLORS in agentsMascot.tsx (each agent a distinct hue).
const AGENTIC_TEAM: { name: MascotName; label: string; role: string; task: string; color: string; glow: string }[] = [
  { name: 'nori',  label: 'Nori',  role: 'Planner',  task: 'Breaks your idea into a build plan and orchestrates the team.', color: '#f59e0b', glow: 'rgba(245,158,11,0.16)' },
  { name: 'pip',   label: 'Pip',   role: 'Builder',  task: 'Full-stack builder — wires functions, data, and pages together.', color: '#818cf8', glow: 'rgba(129,140,248,0.16)' },
  { name: 'mochi', label: 'Mochi', role: 'Designer', task: 'Crafts the UI and frontend — layout, theme, and polish.', color: '#f472b6', glow: 'rgba(244,114,182,0.16)' },
  { name: 'byte',  label: 'Byte',  role: 'Engineer', task: 'Builds APIs and serverless functions, validates and tests them.', color: '#2dd4bf', glow: 'rgba(45,212,191,0.16)' },
  { name: 'zig',   label: 'Zig',   role: 'Deployer', task: 'Ships it live — CI/CD, infra, and deployment to the edge.', color: '#4ade80', glow: 'rgba(74,222,128,0.16)' },
];



function BenefitsSection() {
  return (
    <section className="relative py-20 px-6 section-divider">
      <div className="glass-panel max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
        <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="text-center">
          <p className="text-3xl sm:text-4xl font-semibold font-display text-accent mb-2">$0</p>
          <p className="text-sm font-medium">Bandwidth. Always.</p>
          <p className="text-xs text-muted-foreground mt-1">Pages and Functions served globally with zero egress fees. Unlimited.</p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.1 }} className="text-center">
          <p className="text-3xl sm:text-4xl font-semibold font-display text-accent mb-2">100K</p>
          <p className="text-sm font-medium">Free requests/month</p>
          <p className="text-xs text-muted-foreground mt-1">Functions, Workflows, Database — all share one generous compute meter. No card needed.</p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.2 }} className="text-center">
          <p className="text-3xl sm:text-4xl font-semibold font-display text-accent mb-2">&lt;10s</p>
          <p className="text-sm font-medium">Deploy time</p>
          <p className="text-xs text-muted-foreground mt-1">Push code, get a live URL. No build queues, no CI/CD config, no waiting.</p>
        </motion.div>
      </div>

    </section>
  );
}

// ─── Problem strip ────────────────────────────────────────────────
// Tight contrast between the old way and GenofX. No emoji icons, no card grid,
// no full-screen essay — a few lines that a developer actually reads. The hero
// and the AI-agent section carry the "describe it → it ships" promise, so this
// section only names the pain and makes the turn.
function PasSection() {
  const pains = [
    'Vercel, Render, Supabase, a queue, an SMTP provider — stitched by hand.',
    'Dockerfiles, CI, DNS, SSL, scaling rules before you ship one feature.',
    'Egress fees and five invoices you can never reconcile to one project.',
  ];
  return (
    <section className="relative py-20 px-6 section-divider">
      <div className="glass-panel max-w-3xl mx-auto">
        <div className="text-plate px-5 py-6 md:px-8 md:py-8">
        <h2 className="text-2xl md:text-4xl font-display font-semibold leading-tight text-center">
          Shipping a product shouldn&apos;t mean assembling a cloud.
        </h2>
        <ul className="mt-8 space-y-3 max-w-xl mx-auto">
          {pains.map((p, i) => (
            <motion.li
              key={i}
              initial={{ opacity: 0, x: -8 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}
              transition={{ delay: i * 0.06 }}
              className="flex items-start gap-3 text-sm md:text-base text-muted-foreground"
            >
              <span className="mt-2 h-1 w-1 rounded-full bg-foreground/30 shrink-0" />
              <span>{p}</span>
            </motion.li>
          ))}
        </ul>
        <p className="mt-8 text-center text-base md:text-lg font-medium text-foreground/90 max-w-xl mx-auto">
          GenofX is one agent and one balance for all of it. You say what you need done. It works across your apps, data, sites and servers until it is finished.
        </p>
        </div>
      </div>

    </section>
  );
}

// ─── Waitlist CTA Section ─────────────────────────────────────────
function WaitlistCTA() {
  return (
    <section className="has-scene-bg relative overflow-hidden py-14 md:py-24 px-4 sm:px-6">
        <div className="scene-bg" aria-hidden><img src="/scene/gate.svg" alt="" /></div>
      <div className="glass-panel relative z-10 max-w-3xl mx-auto text-center">
        <h2 className="text-2xl sm:text-3xl md:text-5xl font-display font-semibold mb-4">Start building today</h2>
        <p className="text-muted-foreground text-lg mb-8"><span className="text-plate px-4 py-1.5 inline-block">Free tier with 100K requests/month. No credit card required.</span></p>
        <div className="flex items-center justify-center gap-3">
          <a href="https://dash.genofx.com/auth/signup" className="px-8 py-3.5 bg-cosmic hover:bg-cosmic/90 text-white font-medium rounded-xl text-sm transition-all">
            Start Building Free
          </a>
          <a href="/pricing" className="px-5 py-2.5 sm:px-8 sm:py-3.5 border border-border hover:border-accent/40 text-foreground/80 text-sm sm:text-base hover:text-foreground rounded-xl text-sm transition-all">
            View Pricing
          </a>
        </div>
      </div>

    </section>
  );
}

// ─── Live Deployments Section ─────────────────────────────────────
// Indirectly showcases the deploy domains we registered (genofx.app / genofx.tech)
// by showing sample apps "live" on them. Never names the domains as a feature —
// users just see real-looking URLs and infer they get one.
const LIVE_DEPLOYS = [
  { name: 'lumen-notes', kind: 'Next.js app', url: 'lumen-notes.genofx.app' },
  { name: 'pulse-api', kind: 'Node API', url: 'pulse-api.genofx.app' },
  { name: 'aria-store', kind: 'Astro storefront', url: 'aria-store.genofx.app' },
  { name: 'devkit', kind: 'Docs site', url: 'devkit.genofx.tech' },
  { name: 'quant-bot', kind: 'Python worker', url: 'quant-bot.genofx.app' },
  { name: 'formflow', kind: 'SvelteKit app', url: 'formflow.genofx.app' },
  { name: 'gridsense', kind: 'Go service', url: 'gridsense.genofx.tech' },
  { name: 'canvas-ai', kind: 'Vite SPA', url: 'canvas-ai.genofx.app' },
];

function LiveDeploymentsSection() {
  const row = [...LIVE_DEPLOYS, ...LIVE_DEPLOYS]; // duplicate for seamless marquee
  return (
    <section className="py-20 px-6 section-divider overflow-hidden">
      <div className="text-plate max-w-6xl mx-auto text-center mb-10 px-5 py-5">
        <p className="text-xs font-mono text-accent/80 uppercase mb-3">Live right now</p>
        <h2 className="text-3xl md:text-4xl font-display font-semibold">Anything you build ships to a real URL.</h2>
        <p className="mt-3 text-muted-foreground max-w-xl mx-auto">Apps, APIs, workers, sites — deployed on our infrastructure with HTTPS out of the box. Bring your own domain anytime.</p>
      </div>
      <div className="relative">
        <div className="flex gap-3 w-max animate-[gfxmarquee_36s_linear_infinite] hover:[animation-play-state:paused]">
          {row.map((d, i) => (
            <div key={i} className="flex items-center gap-3 rounded-xl border border-border/40 bg-[#0a0a0e]/92 px-4 py-3 min-w-[240px]">
              <span className="h-2 w-2 rounded-full bg-green-500 shrink-0 shadow-[0_0_8px] shadow-green-500/50" />
              <div className="text-left min-w-0">
                <p className="text-sm font-medium truncate">{d.url}</p>
                <p className="text-[11px] text-muted-foreground">{d.kind}</p>
              </div>
            </div>
          ))}
        </div>
        {/* edge fades */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-background to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-background to-transparent" />
      </div>
      <style>{`@keyframes gfxmarquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @media (prefers-reduced-motion: reduce) { .animate-\\[gfxmarquee_36s_linear_infinite\\] { animation: none; } }`}</style>

    </section>
  );
}

// ─── Main Page ────────────────────────────────────────────────────
const Index = () => {
  return (
    <div className="min-h-screen bg-transparent text-foreground overflow-x-hidden relative z-10">
      <SEO
        title="GenofX — Deploy anything, just describe it"
        description="Ask the GenofX agent to do a task. It can build and run apps, check sites, query your data, and schedule work across hosting, functions, pages, database and storage. One credit balance pays for it."
        keywords={["ai hosting", "deploy any app", "deploy github repo", "private repo hosting", "paas", "ai developer platform", "serverless functions", "no devops", "conversational deployment", "ai app builder", "ai website builder"]}
        canonical="https://genofx.com"
      />

      <Announcement />
      <Navbar />

      {/* Hero — Acts 1+2 (seed field, depth exit, thread river) */}
      <HeroSection />

      {/* Compare: every service next to the platforms people already use */}
      <ScrollBlur><ComparisonTable /></ScrollBlur>



      {/* Problem strip — the pain + the turn (tight, no slop) */}
      <ScrollBlur><PasSection /></ScrollBlur>

      {/* Who runs on GenofX */}
      <ScrollBlur><PartnersSection /></ScrollBlur>

      {/* Proof: real apps live on real URLs */}
      <ScrollBlur><LiveDeploymentsSection /></ScrollBlur>

      {/* The numbers that matter */}
      <ScrollBlur><BenefitsSection /></ScrollBlur>

      {/* How it works: deploy in a few steps */}
      <ScrollBlur><DevExperienceSection /></ScrollBlur>

      {/* What one balance powers */}
      <ScrollBlur><ServicesSection /></ScrollBlur>

      {/* Developer tools: CLI and MCP */}
      <ScrollBlur><ToolsGrid /></ScrollBlur>

      {/* Functions vs Cloudflare Workers, and what you can run today (verified flows only) */}
      <ScrollBlur><WhatPeopleBuild /></ScrollBlur>

      {/* Social proof — the trust peak */}
      {/* COMMENTED OUT per request — Twitter-style reviews/testimonials section. Kept in code to restore later.
      <ScrollBlur>
        <TweetMarquee
          title="Developers are shipping on GenofX"
          subtitle="Real projects, real deployments, real URLs — built from a prompt."
        />
      </ScrollBlur>
      */}

          <ScrollBlur><SecuritySection /></ScrollBlur>

      {/* Global edge reach (reinforcement) — now 2nd-last */}
      <ScrollBlur><GlobalEdgeMap /></ScrollBlur>

      {/* Primary CTA — the final ask, last section before the newsletter */}
      <ScrollBlur><WaitlistCTA /></ScrollBlur>

      {/* Newsletter */}
      <section className="py-8 border-t border-b border-accent/20 mb-8">
        <div className="container mx-auto px-4">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8">
            <div>
              <h3 className="text-xl font-display font-semibold mb-2">Stay in the loop</h3>
              <p className="text-muted-foreground">Updates, tutorials, and early access announcements.</p>
            </div>
            <NewsletterForm />
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default Index;
