/**
 * One comparison table for every service: GenofX next to the platforms people compare us with.
 * Logos: public/competitors/<key>.svg (Cloudflare, Vercel, Render, Railway) and public/genofx-icon.png.
 * Until a logo file exists the header shows the name only, so the table never breaks.
 * Only rows we can state plainly. Where a competitor is ahead, the cell says so.
 */
import { useState } from "react";

type Col = { key: string; name: string; logo?: string };

const COLS: Col[] = [
  { key: "genofx", name: "GenofX", logo: "/genofx-icon.png" },
  { key: "cloudflare", name: "Cloudflare", logo: "/competitors/cloudflare.svg" },
  { key: "vercel", name: "Vercel", logo: "/competitors/vercel.svg" },
  { key: "render", name: "Render", logo: "/competitors/render.svg" },
  { key: "railway", name: "Railway", logo: "/competitors/railway.svg" },
];

type Row = { service: string; label: string; cells: [string, string, string, string, string] };

const ROWS: Row[] = [
  { service: "Functions", label: "Where the code runs", cells: ["AWS Lambda, us-east-1", "Cloudflare edge network", "Vercel Functions", "Render services", "Railway services"] },
  { service: "Functions", label: "Deploy from a Git repo", cells: ["Yes, with build", "Yes", "Yes", "Yes", "Yes"] },
  { service: "Functions", label: "Storage bindings", cells: ["KV, D1, queue producer", "KV, R2, D1, Queues, Durable Objects", "Vercel storage products", "Managed Postgres", "Managed databases"] },
  { service: "Functions", label: "Scheduled jobs (cron)", cells: ["Yes", "Yes", "Yes", "Yes", "Yes"] },
  { service: "Pages", label: "Static sites from a repo", cells: ["Yes, git build and upload", "Yes", "Yes", "Yes", "Yes"] },
  { service: "Hosting", label: "Run a Docker image", cells: ["Yes, one container or a compose stack", "Workers are not containers", "Container images in beta, for functions", "Yes", "Yes"] },
  { service: "Hosting", label: "Build from a Dockerfile in your repo", cells: ["Yes", "No", "Beta, for functions", "Yes", "Yes"] },
  { service: "Database", label: "Managed SQL database", cells: ["Durable SQLite via bindings", "D1 (SQLite)", "Partner Postgres", "Managed Postgres", "Managed Postgres"] },
  { service: "All", label: "Deploy on every push", cells: ["Yes, with commit status", "Yes", "Yes", "Yes", "Yes"] },
  { service: "All", label: "Billing", cells: ["Prepaid credits, one balance for every service", "Plan fee and usage", "Plan fee, seats and usage", "Workspace fee and instances", "Plan fee counted as usage"] },
  { service: "All", label: "Free tier", cells: ["Free allowance on every service", "Free plan with limits", "Hobby plan for non-commercial use", "Free instances, cold starts", "$5 trial, then limited"] },
];

function Header({ col, idx }: { col: Col; idx: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <th scope="col" className={`px-4 py-5 text-left align-bottom ${idx === 0 ? "bg-primary/10" : ""}`}>
      <div className="flex flex-col items-start gap-3">
        <div className="flex h-10 items-center">
          {col.logo && !broken ? (
            <img src={col.logo} alt={`${col.name} logo`} width={36} height={36} className="h-9 w-9 object-contain"
              onError={() => setBroken(true)} />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-card text-sm font-semibold text-muted-foreground ring-1 ring-border/60">
              {col.name.charAt(0)}
            </span>
          )}
        </div>
        <span className={`text-base font-semibold ${idx === 0 ? "text-primary" : "text-foreground"}`}>{col.name}</span>
      </div>
    </th>
  );
}

export function ComparisonTable() {
  return (
    <section id="compare" className="px-4 py-20 sm:px-6 md:py-28">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">Compare</p>
        <h2 className="mt-3 text-4xl font-semibold leading-tight md:text-5xl">GenofX next to the platforms you already know</h2>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
          One table for every service. Where a competitor is ahead, the table says so.
        </p>
        <div className="mt-10 overflow-x-auto rounded-3xl bg-card ring-1 ring-border/60">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border/70">
                <th scope="col" className="w-[210px] px-4 py-5 align-bottom text-sm font-medium text-muted-foreground">Service</th>
                {COLS.map((c, i) => <Header key={c.key} col={c} idx={i} />)}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.service + r.label} className="border-b border-border/40 last:border-0">
                  <th scope="row" className="px-4 py-4 align-top">
                    <span className="block text-xs font-medium uppercase tracking-wider text-muted-foreground">{r.service}</span>
                    <span className="mt-1 block text-sm font-semibold text-foreground">{r.label}</span>
                  </th>
                  {r.cells.map((cell, i) => (
                    <td key={i} className={`px-4 py-4 align-top text-sm leading-relaxed ${i === 0 ? "bg-primary/5 text-foreground" : "text-muted-foreground"}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          Choose GenofX when you want the code, its data, its scheduled work and its hosting in one place, paid from one balance.
          Choose a competitor where it leads: Cloudflare's edge network and Durable Objects, and Vercel's frontend tooling.
        </p>
      </div>
    </section>
  );
}
