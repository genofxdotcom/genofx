import { useEffect, useState } from "react";
import { siGithub } from "simple-icons";
import { GITHUB_URL } from "@/components/ui/manixh";

const REPO_API = "https://api.github.com/repos/genofxdotcom/genofx";
const CACHE_KEY = "genofx:gh-stars";
const HOUR = 3600e3;

/** Star count, cached for an hour in sessionStorage so the page does not spend the anonymous GitHub API quota. */
function useStars(): number | null {
  const [stars, setStars] = useState<number | null>(null);
  useEffect(() => {
    try {
      const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (hit && Date.now() - hit.at < HOUR) { setStars(hit.n); return; }
    } catch {}
    let alive = true;
    fetch(REPO_API, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || typeof d.stargazers_count !== "number") return;
        if (alive) setStars(d.stargazers_count);
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ n: d.stargazers_count, at: Date.now() })); } catch {}
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return stars;
}

/** GitHub star button for the navbar: the GitHub mark, "Star", and the live count. */
export function GithubStars({ className = "" }: { className?: string }) {
  const stars = useStars();
  return (
    <a
      href={GITHUB_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={stars == null ? "Star GenofX on GitHub" : `Star GenofX on GitHub, ${stars} stars`}
      className={`group inline-flex h-9 items-center overflow-hidden rounded-[4px] border border-border bg-card text-sm text-foreground transition-colors hover:border-[#888] ${className}`}
    >
      <span className="inline-flex items-center gap-2 px-3">
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true"><path d={siGithub.path} /></svg>
        Star
      </span>
      <span className="flex h-full items-center border-l border-border px-3 font-mono text-xs tabular-nums text-muted-foreground transition-colors group-hover:text-foreground">
        {stars == null ? "·" : stars.toLocaleString()}
      </span>
    </a>
  );
}
