/**
 * WelcomeWizard — a short first-run guide. Three steps, each with one real action:
 *   1. Pick a starting point (ask the agent, deploy a repository, publish a site)
 *   2. Connect a Git account (optional; needed for private repositories)
 *   3. How credits work, then finish
 * Finishing or skipping stores onboarding:completed so it never returns on its own.
 */
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  GithubIcon as Github,
  ArrowRight01Icon as ArrowRight,
  ArrowLeft01Icon as ArrowLeft,
  CheckmarkCircle01Icon as CheckmarkCircle,
  CreditCardIcon as CreditCard,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const ONBOARDING_KEY = "onboarding:completed";

const PATHS = [
  { id: "repo", title: "Deploy a repository", body: "Connect a GitHub or GitLab repo. GenofX builds it and runs it with its bindings.", href: "/functions" },
  { id: "site", title: "Publish a site", body: "Point at a static site repo or upload files. It goes live on its own address.", href: "/pages" },
  { id: "cli", title: "Use the CLI or MCP", body: "Run genofx from your terminal, or connect an MCP client with a token from Settings.", href: "/settings" },
];

const PRICES = [
  ["Hosted app (256 MB)", "$4.00 / month, sleeps when idle"],
  ["Functions", "$0.60 per million requests, 100K free a month"],
  ["Storage", "$0.08 / GB / month after 1 GB free"],
  ["Database rows", "$0.01 per 2M rows read"],
];

function finish() {
  try { localStorage.setItem(ONBOARDING_KEY, "1"); } catch {}
}

export default function WelcomeWizard({ open, onClose, onStartProject }: { open: boolean; onClose: () => void; onStartProject?: () => void }) {
  const [step, setStep] = useState(0);
  const [pick, setPick] = useState<string>("agent");
  const last = step === 2;
  const chosen = PATHS.find((p) => p.id === pick) || PATHS[0];

  const close = () => { finish(); onClose(); };
  const go = () => { finish(); onClose(); window.location.href = chosen.href; };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{step === 0 ? "Where do you want to start?" : step === 1 ? "Connect your code (optional)" : "How credits work"}</DialogTitle>
          <DialogDescription>Step {step + 1} of 3</DialogDescription>
        </DialogHeader>

        {step === 0 && (
          <div role="radiogroup" aria-label="Starting point" className="grid gap-2">
            {PATHS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={pick === p.id}
                onClick={() => setPick(p.id)}
                className={`grid gap-1 rounded-xl p-4 text-left ring-1 ${pick === p.id ? "bg-muted/60 ring-foreground/25" : "bg-card ring-border/60 hover:bg-muted/40"}`}
              >
                <span className="text-sm font-medium text-foreground">{p.title}</span>
                <span className="text-sm text-muted-foreground">{p.body}</span>
              </button>
            ))}
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-3 text-sm text-muted-foreground">
            <p>Public repositories work without a connection. Private repositories and automatic redeploys need GitHub or GitLab connected.</p>
            <div className="flex items-center gap-3 rounded-xl bg-card p-4 ring-1 ring-border/60">
              <HugeiconsIcon icon={Github} className="h-5 w-5 text-foreground/80" />
              <div className="grid flex-1 gap-0.5">
                <span className="text-sm font-medium text-foreground">GitHub and GitLab</span>
                <span className="text-xs text-muted-foreground">Connect from Settings, or pick a repo when you create something.</span>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">One credit balance pays for everything. Credits never expire. Top up from $10.</p>
            <dl className="grid gap-px overflow-hidden rounded-xl bg-border/50 ring-1 ring-border/60">
              {PRICES.map(([item, cost]) => (
                <div key={item} className="flex items-center justify-between gap-3 bg-card px-4 py-2.5">
                  <dt className="text-sm text-foreground">{item}</dt>
                  <dd className="text-sm text-muted-foreground">{cost}</dd>
                </div>
              ))}
            </dl>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <HugeiconsIcon icon={CreditCard} className="h-3.5 w-3.5" /> Free tier: 1 sleeping app, 100 functions, 10 pages, 1 GB storage. No card needed.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" onClick={close}>Skip for now</Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep(step - 1)}>
                <HugeiconsIcon icon={ArrowLeft} className="h-3.5 w-3.5" /> Back
              </Button>
            )}
            {!last && (
              <Button onClick={() => setStep(step + 1)}>
                Next <HugeiconsIcon icon={ArrowRight} className="h-3.5 w-3.5" />
              </Button>
            )}
            {last && (
              <Button onClick={onStartProject ? () => { finish(); onStartProject(); } : go}>
                <HugeiconsIcon icon={CheckmarkCircle} className="h-3.5 w-3.5" /> {pick === "agent" ? "Open the agent" : "Continue"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
