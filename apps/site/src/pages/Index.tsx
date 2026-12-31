import { Navbar } from "@/components/Navbar";
import { EarthBlaze } from "@/components/ui/earth-blaze";
import { PITCH, SITE_TITLE } from "@/lib/pitch";
import { Footer } from "@/components/Footer";
import { SEO } from "@/components/SEO";
import { Section, SectionTitle, Card, Pill, ButtonPrimary, ButtonGhost, GITHUB_URL, CONTRIBUTE_URL } from "@/components/ui/manixh";

const SIGN_UP = "https://dash.genofx.com/auth/signup";

const PLATFORM = [
  { title: "Hosting", body: "Run a Git repository or a Docker image as a live app. Pick a region and a memory size; pay by the hour.", shot: "/showcase/hosting.jpg" },
  { title: "Functions", body: "Serverless code with its own HTTPS URL. Node and Python, cron schedules, and bindings for KV and databases." },
  { title: "Pages", body: "Static sites and framework apps built from your repository. Redirects, headers, and edge functions on /api/*." },
  { title: "Database", body: "SQLite databases you can query from your code, with migrations run at deploy time." },
  { title: "Storage", body: "Object storage for files and snapshots. Priced per gigabyte-month, the same rate as everything else." },
];

const STEPS = [
  { n: "01", title: "Connect", body: "Sign in and connect a GitHub or GitLab repository, or paste a Docker image." },
  { n: "02", title: "Build", body: "GenofX detects the framework, builds it, and checks that the result answers before it goes live." },
  { n: "03", title: "Ship", body: "Your app gets its own address. Connected repositories deploy again on each push to the branch you choose." },
];

const Index = () => (
  <div className="min-h-screen bg-background text-foreground">
    <SEO title="GenofX: deploy anything to a real URL" description="Hosting, functions, pages, databases and storage in one platform. Pay as you go. The code is public; contributions are welcome." />
    <Navbar />

    {/* Hero: the EarthBlaze backdrop (Earth horizon, stars, nebula) is the signature of the landing page. */}
    <section className="relative isolate overflow-hidden rounded-[6px]">
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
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
        <div className="absolute inset-0" style={{ background: "radial-gradient(70% 55% at 50% 40%, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.18) 45%, transparent 80%)" }} />
      </div>
    <Section className="pb-12 pt-20 md:pt-28">
      <div className="max-w-[760px]">
        <Pill>{PITCH}</Pill>
        <h1 className="mt-6 text-[40px] md:text-[64px] font-bold leading-[1.05] tracking-[-0.02em]">
          Deploy anything.<br />
          <span className="text-muted-foreground">Just describe it.</span>
        </h1>
        <p className="mt-6 max-w-[600px] text-base md:text-lg leading-relaxed text-muted-foreground">
          Websites, apps, serverless functions, databases and storage in one place. Pay as you go: credits never expire.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <ButtonPrimary href={SIGN_UP}>Get started free</ButtonPrimary>
          <ButtonGhost href={CONTRIBUTE_URL}>Contribute on GitHub →</ButtonGhost>
        </div>
      </div>
      <pre className="mt-12 overflow-x-auto rounded-[4px] border border-border bg-card p-5 font-mono text-sm leading-relaxed text-muted-foreground">
        <span className="text-foreground/50">$ </span>genofx auth login{"\n"}
        <span className="text-foreground/50">$ </span>genofx hosting create{"\n"}
        <span className="text-foreground/50"># your app gets a live URL</span>
      </pre>
    </Section>
    </section>

    {/* Platform */}
    <Section id="features">
      <SectionTitle eyebrow="Platform" title="Everything a product needs, in one place.">
        One account, one bill, one dashboard. Each service is metered on its own, so you only pay for what runs.
      </SectionTitle>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PLATFORM.map((s) => (
          <Card key={s.title}>
            {s.shot && <img src={s.shot} alt={`${s.title} in the GenofX dashboard`} loading="lazy" className="mb-5 aspect-[16/10] w-full rounded-[4px] border border-border object-cover" />}
            <h3 className="text-lg font-semibold">{s.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
          </Card>
        ))}
      </div>
    </Section>

    {/* How it works */}
    <Section id="how-it-works">
      <SectionTitle eyebrow="How it works" title="From a repository to a live URL." />
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map((s) => (
          <Card key={s.n}>
            <p className="font-mono text-sm text-muted-foreground">{s.n}</p>
            <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
          </Card>
        ))}
      </ol>
    </Section>

    {/* Open code */}
    <Section>
      <Card className="flex flex-col gap-6 p-8 md:flex-row md:items-center md:justify-between">
        <div className="max-w-[560px]">
          <p className="font-mono text-sm text-muted-foreground">Public code</p>
          <h2 className="mt-3 text-[26px] md:text-[32px] font-semibold leading-tight">Read it, report on it, contribute to it.</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            The platform code is on GitHub. Contributions go through pull requests. Security reports go to SECURITY.md, not to a public issue.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <ButtonPrimary href={GITHUB_URL}>View on GitHub</ButtonPrimary>
          <ButtonGhost href={CONTRIBUTE_URL}>Contribution guide</ButtonGhost>
        </div>
      </Card>
    </Section>

    {/* Pricing teaser */}
    <Section>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h3 className="text-lg font-semibold">Pay as you go</h3>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">One price list for every account. Top up when you need to; credits never expire. Hosting is billed by the hour while an app runs.</p>
          <a href="/pricing" className="mt-5 inline-block text-sm text-foreground underline-offset-4 hover:underline">See pricing →</a>
        </Card>
        <Card>
          <h3 className="text-lg font-semibold">Built for developers</h3>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">A CLI for scripts and CI, an MCP endpoint for AI agents, and documentation for every service.</p>
          <div className="mt-5 flex gap-4 text-sm">
            <a href="/docs" className="text-foreground underline-offset-4 hover:underline">Docs →</a>
            <a href="/mcp" className="text-foreground underline-offset-4 hover:underline">MCP →</a>
            <a href="/cli" className="text-foreground underline-offset-4 hover:underline">CLI →</a>
          </div>
        </Card>
      </div>
    </Section>

    {/* Final CTA */}
    <Section className="pb-24">
      <div className="rounded-[4px] border border-border bg-card px-6 py-14 text-center md:px-12">
        <h2 className="text-[28px] md:text-[40px] font-semibold leading-tight">Start with one app. Keep the code in your hands.</h2>
        <p className="mx-auto mt-4 max-w-[560px] text-base leading-relaxed text-muted-foreground">Sign up, deploy a repository, and read the source whenever you want to know how it works.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonPrimary href={SIGN_UP}>Get started free</ButtonPrimary>
          <ButtonGhost href={GITHUB_URL}>Contribute on GitHub →</ButtonGhost>
        </div>
      </div>
    </Section>

    <Footer />
  </div>
);

export default Index;
