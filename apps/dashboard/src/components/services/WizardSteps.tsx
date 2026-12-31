/**
 * WizardSteps — the shared step indicator for create flows (Pages, Hosting, Functions).
 * Done steps show a check, the current step is highlighted in the brand accent, upcoming steps are quiet.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon as ArrowRight } from '@hugeicons/core-free-icons';

export function WizardSteps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap items-center gap-2">
      {steps.map((step, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={step} className="flex items-center gap-2">
            <div
              aria-current={now ? 'step' : undefined}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 ${
                now ? 'bg-accent/10 text-foreground ring-accent/30'
                  : done ? 'bg-green-500/10 text-green-500 ring-green-500/20'
                  : 'bg-muted/20 text-muted-foreground ring-border/40'
              }`}
            >
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
                done ? 'bg-green-500 text-white' : now ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'
              }`}>
                {done ? '✓' : i + 1}
              </span>
              {step}
            </div>
            {i < steps.length - 1 && (
              <HugeiconsIcon icon={ArrowRight} aria-hidden className={`h-3 w-3 ${done ? 'text-green-500/60' : 'text-muted-foreground/40'}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
