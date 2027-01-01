import { siGithub, siCloudflare, siVercel, siRailway } from "simple-icons";
import { Section, SectionTitle, GITHUB_URL } from "@/components/ui/manixh";

type Mark = "yes" | "no";
const COLS = [
  { name: "GenofX", icon: null },
  { name: "Cloudflare", icon: siCloudflare },
  { name: "Vercel", icon: siVercel },
  { name: "Railway", icon: siRailway },
];
/** Rows are limited to things that are stated on each provider's public product pages. Check their docs before deciding. */
const ROWS: { label: string; values: Mark[] }[] = [
  { label: "Deploy a Git repository", values: ["yes", "yes", "yes", "yes"] },
  { label: "Deploy a Docker image", values: ["yes", "no", "no", "yes"] },
  { label: "Serverless functions", values: ["yes", "yes", "yes", "yes"] },
  { label: "SQLite database built in", values: ["yes", "yes", "no", "no"] },
  { label: "Public platform code", values: ["yes", "no", "no", "no"] },
];

function Cell({ mark }: { mark: Mark }) {
  return mark === "yes" ? (
    <span className="text-foreground" aria-label="Yes">●</span>
  ) : (
    <span className="text-muted-foreground" aria-label="No">○</span>
  );
}

export function CompareTable() {
  return (
    <Section id="compare">
      <SectionTitle eyebrow="Comparison" title="Where GenofX sits next to the usual platforms." />
      <div className="overflow-x-auto rounded-[6px] border border-border bg-[#0d0d10]">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="px-5 py-4 text-left font-normal text-muted-foreground">Capability</th>
              {COLS.map((c) => (
                <th key={c.name} scope="col" className="px-4 py-4 text-center font-semibold">
                  <span className="inline-flex items-center gap-2">
                    {c.icon && <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true"><path d={c.icon.path} /></svg>}
                    {c.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.label} className="border-b border-border last:border-0">
                <th scope="row" className="px-5 py-3.5 text-left font-normal">{r.label}</th>
                {r.values.map((m, i) => (
                  <td key={i} className="px-4 py-3.5 text-center"><Cell mark={m} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Competitor entries reflect their public product pages at the time of writing. Check each provider's documentation before you decide. <a className="underline-offset-4 hover:underline" href={GITHUB_URL}>Corrections are welcome.</a>
      </p>
    </Section>
  );
}
