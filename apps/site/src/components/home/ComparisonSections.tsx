/**
 * Two honest sections for the landing page:
 *  - GenofX functions vs Cloudflare Workers: only facts we can state (where code runs, bindings, what each lacks).
 *  - What people build: the three flows we have run end to end.
 * No latency or price numbers here: none are measured against a competitor yet.
 */
const ROWS: { label: string; genofx: string; workers: string }[] = [
  { label: "Where the code runs", genofx: "AWS Lambda, us-east-1, today", workers: "Cloudflare's global edge network" },
  { label: "Deploy from a Git repo", genofx: "Yes. Reads wrangler.toml, wrangler.jsonc or wrangler.json, runs the build", workers: "Yes, with wrangler and Git integration" },
  { label: "Storage bindings", genofx: "KV, R2, D1 database, queue producer", workers: "KV, R2, D1, Queues, Durable Objects" },
  { label: "Scheduled jobs (cron)", genofx: "Yes. Cron triggers from the wrangler config", workers: "Yes" },
  { label: "Static assets", genofx: "Text assets (HTML, CSS, JS). Binary files such as images are not supported yet", workers: "Yes, including binary files" },
  { label: "Durable Objects", genofx: "Not supported yet", workers: "Yes" },
  { label: "Billing", genofx: "Prepaid credits, one balance for everything you run. No subscription", workers: "Cloudflare plan and usage" },
];

export function FunctionsCompare() {
  return (
    <section className="px-4 py-16 sm:px-6 md:py-24">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-semibold text-foreground/80">Functions</p>
        <h2 className="mt-2 text-3xl font-semibold leading-tight md:text-4xl">GenofX functions next to Cloudflare Workers</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Both deploy code from a repository. The difference is where it runs and what each one includes.
          Where Cloudflare is ahead, we say so.
        </p>
        <div className="mt-8 overflow-hidden rounded-2xl bg-card ring-1 ring-border/60">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border/60 text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">&nbsp;</th>
                <th scope="col" className="px-4 py-3 font-medium text-foreground">GenofX</th>
                <th scope="col" className="px-4 py-3 font-medium">Cloudflare Workers</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.label} className="border-b border-border/40 last:border-0 align-top">
                  <th scope="row" className="px-4 py-3 font-medium text-foreground/90">{r.label}</th>
                  <td className="px-4 py-3 text-foreground/85">{r.genofx}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.workers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Choose GenofX when you want the code, its data and its scheduled work in one place, paid from one balance.
          Choose Cloudflare when you need edge placement or Durable Objects today.
        </p>
      </div>
    </section>
  );
}

const USE_CASES = [
  {
    title: "A web app with an API",
    body: "A Vite React front end deployed from its repository, with its API on the same domain. Tested end to end.",
    proof: "Builds from the repo, serves the app, answers /api routes.",
  },
  {
    title: "A worker that reads a database",
    body: "A Worker reads rows from its D1 binding and shows them on a page. The migration is applied before the first request.",
    proof: "Tested end to end: rows written through the binding come back on the page.",
  },
  {
    title: "A scheduled check",
    body: "A function runs every five minutes from a cron trigger and writes its result to KV.",
    proof: "Tested end to end: the scheduled handler ran and its KV key was written.",
  },
];

export function WhatPeopleBuild() {
  return (
    <section className="px-4 py-16 sm:px-6 md:py-24">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-semibold text-foreground/80">What you can run</p>
        <h2 className="mt-2 text-3xl font-semibold leading-tight md:text-4xl">Three things you can do today</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {USE_CASES.map((u) => (
            <div key={u.title} className="grid content-start gap-3 rounded-2xl bg-card p-6 ring-1 ring-border/60">
              <h3 className="text-lg font-semibold">{u.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{u.body}</p>
              <p className="mt-auto border-t border-border/50 pt-3 text-xs text-foreground/70">{u.proof}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
