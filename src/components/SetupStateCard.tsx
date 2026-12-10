import { Wrench } from 'lucide-react';
import type { ReactNode } from 'react';

interface SetupStateCardProps {
  title: string;
  summary: string;
  nextStep: string;
  action?: ReactNode;
}

export function SetupStateCard({
  title,
  summary,
  nextStep,
  action,
}: SetupStateCardProps) {
  return (
    <section className="rounded-2xl bg-[var(--app-surface-subtle)] border border-[var(--app-border)] p-4 sm:p-5 space-y-2.5">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[var(--app-surface)] border border-[var(--app-border)] text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
          <Wrench className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Integration setup state
          </div>
          <h3 className="text-sm font-semibold text-[var(--app-ink-strong)]">
            {title}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--app-ink-muted)] leading-relaxed">
            {summary}
          </p>
          <p className="text-xs text-[var(--app-ink)] leading-relaxed pt-1">
            <span className="font-semibold">Next step:</span> {nextStep}
          </p>
        </div>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </section>
  );
}
