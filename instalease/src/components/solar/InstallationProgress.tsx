/**
 * Step-by-step installation progress for a solar/tubewell system. Used by
 * staff (installations page) and customers (portal).
 */

import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  INSTALL_STATUS_LABELS,
  STATUS_DATE,
  type InstallStatus,
  type SolarInstallation,
} from '@/lib/domain/installations';

const formatDate = (value: string | null | undefined) =>
  value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

export function InstallationProgress({ steps, installation }: {
  steps: readonly InstallStatus[];
  installation: Pick<SolarInstallation, 'status'> & Partial<SolarInstallation> | null;
}) {
  const status = installation?.status ?? null;
  if (status === 'cancelled') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <X className="size-4 text-destructive" aria-hidden /> Installation cancelled
      </p>
    );
  }
  const reached = status ? steps.indexOf(status) : -1;

  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2" aria-label="Installation progress">
      {steps.map((step, index) => {
        const done = index <= reached;
        const current = index === reached;
        const field = STATUS_DATE[step];
        const date = field && installation ? formatDate(installation[field] as string | null) : null;
        return (
          <li key={step} className="flex items-center gap-1" aria-current={current ? 'step' : undefined}>
            <span
              className={cn(
                'flex size-6 items-center justify-center rounded-full border text-xs transition-colors duration-500',
                done ? 'border-transparent bg-gradient-to-br from-purple-600 to-blue-500 text-white' : 'bg-card text-muted-foreground',
                current && 'ring-2 ring-purple-500/30',
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : index + 1}
            </span>
            <span className={cn('text-xs', done ? 'font-medium' : 'text-muted-foreground')}>
              {INSTALL_STATUS_LABELS[step]}
              {date && done && <span className="block text-[10px] font-normal text-muted-foreground">{date}</span>}
            </span>
            {index < steps.length - 1 && (
              <span aria-hidden className={cn('mx-1 h-0.5 w-4 rounded', index < reached ? 'bg-purple-500' : 'bg-muted')} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
