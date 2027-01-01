import { GITHUB_URL, CONTRIBUTE_URL } from "@/components/ui/manixh";

/** Footer: only links to routes this site serves. Contribution and licence links are always present. */
const COLUMNS = [
  { title: "Product", links: [
    { label: "Platform", href: "/#features" },
    { label: "Pricing", href: "/pricing" },
    { label: "CLI", href: "/cli" },
    { label: "MCP", href: "/mcp" },
  ] },
  { title: "Resources", links: [
    { label: "Docs", href: "/docs" },
    { label: "Blog", href: "/blog" },
    { label: "Changelog", href: "/changelog" },
    { label: "Security", href: "/security" },
  ] },
  { title: "Company", links: [
    { label: "About", href: "/about" },
    { label: "Contact", href: "/contact" },
    { label: "Privacy", href: "/privacy" },
    { label: "Terms", href: "/terms" },
    { label: "Refunds", href: "/refund-policy" },
    { label: "Cookies", href: "/cookies" },
  ] },
];

export const Footer = () => (
  <footer className="border-t border-border">
    <div className="mx-auto grid max-w-[1080px] gap-10 px-5 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)] md:px-8">
      <div>
        <p className="text-base font-semibold text-foreground">GenofX</p>
        <p className="mt-3 max-w-[300px] text-sm leading-relaxed text-muted-foreground">Deploy anything to a real URL. Built in public, with contributions welcome.</p>
        <div className="mt-5 flex flex-col gap-2 text-sm">
          <a href={GITHUB_URL} className="text-foreground hover:underline underline-offset-4">GitHub repository →</a>
          <a href={CONTRIBUTE_URL} className="text-muted-foreground hover:text-foreground">How to contribute</a>
          <a href={`${GITHUB_URL}/blob/main/SECURITY.md`} className="text-muted-foreground hover:text-foreground">Report a vulnerability</a>
        </div>
      </div>
      {COLUMNS.map((c) => (
        <nav key={c.title} aria-label={c.title}>
          <p className="font-mono text-sm text-muted-foreground">{c.title}</p>
          <ul className="mt-4 space-y-2.5">
            {c.links.map((l) => (
              <li key={l.label}><a href={l.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{l.label}</a></li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
    <div className="mx-auto max-w-[1080px] overflow-hidden px-5 md:px-8" aria-hidden="true">
      <p className="select-none whitespace-nowrap text-center font-semibold leading-[0.8] tracking-[-0.04em] text-foreground/[0.07] text-[clamp(5rem,22vw,20rem)]">GenofX</p>
    </div>
    <div className="border-t border-border">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-2 px-5 py-6 font-mono text-xs text-muted-foreground md:flex-row md:justify-between md:px-8">
        <span>© 2026 GenofX. All rights reserved.</span>
        <span>Code is public. Licence: all rights reserved, contributions by pull request.</span>
      </div>
    </div>
  </footer>
);
