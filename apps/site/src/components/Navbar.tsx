import { useState } from "react";
import { Link } from "react-router-dom";
import genofxLogo from "@/assets/genofx-logo.png";
import { SoundToggle } from "@/components/SoundToggle";
import { GITHUB_URL, ButtonGhost, ButtonPrimary } from "@/components/ui/manixh";

const links = [
  { label: "Product", href: "/#features" },
  { label: "Docs", href: "/docs" },
  { label: "Pricing", href: "/pricing" },
  { label: "Blog", href: "/blog" },
  { label: "Changelog", href: "/changelog" },
];

const SIGN_IN = "https://dash.genofx.com/auth/login";
const SIGN_UP = "https://dash.genofx.com/auth/signup";

/** Top bar: sticky, blurred, one line of links, Sign in, Contribute and Get started. */
export const Navbar = () => {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-[1000] border-b border-border/60 bg-[rgba(11,13,14,0.6)] backdrop-blur-[12px]">
      <div className="mx-auto flex h-16 max-w-[1080px] items-center justify-between gap-4 px-5 md:px-8">
        <Link to="/" className="flex items-center gap-2" aria-label="GenofX home">
          <img src={genofxLogo} alt="" className="h-7 w-auto" />
          <span className="text-base font-semibold text-foreground">GenofX</span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-6 lg:flex">
          {links.map((l) => (
            <a key={l.label} href={l.href} className="text-sm text-muted-foreground transition-colors duration-200 hover:text-foreground">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <SoundToggle />
          <ButtonGhost href={GITHUB_URL} className="border border-transparent">Contribute</ButtonGhost>
          <ButtonGhost href={SIGN_IN}>Sign in</ButtonGhost>
          <ButtonPrimary href={SIGN_UP}>Get started</ButtonPrimary>
        </div>

        <button
          type="button"
          className="rounded-[4px] border border-border px-3 py-2 text-sm text-foreground lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>

      {open && (
        <div id="mobile-menu" className="border-t border-border bg-background px-5 py-4 lg:hidden">
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            {links.map((l) => (
              <a key={l.label} href={l.href} onClick={() => setOpen(false)} className="rounded-[4px] px-3 py-3 text-base text-foreground hover:bg-card">
                {l.label}
              </a>
            ))}
            <a href={GITHUB_URL} className="rounded-[4px] px-3 py-3 text-base text-foreground hover:bg-card">Contribute on GitHub</a>
            <a href={SIGN_IN} className="rounded-[4px] px-3 py-3 text-base text-muted-foreground hover:bg-card">Sign in</a>
            <ButtonPrimary href={SIGN_UP} className="mt-2 w-full">Get started</ButtonPrimary>
          </nav>
        </div>
      )}
    </header>
  );
};
