'use client';

/**
 * Staff view of every solar/tubewell contract with its installation progress.
 * Staff start tracking, move the status forward with its date, record the
 * net-metering reference and leave a note the customer sees in the portal.
 */

import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useSaveInstallation, useSolarContracts, type SolarContractRow } from '@/hooks/use-solar-operations';
import {
  INSTALL_STATUS_LABELS,
  installationIssues,
  installSteps,
  isClosed,
  type InstallDates,
  type InstallStatus,
} from '@/lib/domain/installations';
import { describeSolar, parseSolarAttributes } from '@/lib/domain/solar';
import { InstallationProgress } from './InstallationProgress';

const DATE_FIELDS: { field: keyof InstallDates; label: string; netMetering?: boolean }[] = [
  { field: 'survey_date', label: 'Survey date' },
  { field: 'installed_date', label: 'Installed date' },
  { field: 'net_metering_applied_date', label: 'Net metering applied', netMetering: true },
  { field: 'net_metering_approved_date', label: 'Net metering approved', netMetering: true },
  { field: 'handed_over_date', label: 'Handed over' },
];

const FILTERS = ['open', 'not_started', 'closed', 'all'] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<Filter, string> = { open: 'In progress', not_started: 'Not started', closed: 'Closed', all: 'All' };

const todayInKarachi = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });

export function InstallationTracker() {
  const { data: rows = [], isLoading, error } = useSolarContracts();
  const [filter, setFilter] = useState<Filter>('open');
  const [editing, setEditing] = useState<string | null>(null);

  const visible = useMemo(() => rows.filter((row) => {
    const status = row.installation?.status;
    switch (filter) {
      case 'open': return !!status && !isClosed(status);
      case 'not_started': return !status && row.contract_status !== 'rejected';
      case 'closed': return !!status && isClosed(status);
      default: return true;
    }
  }), [rows, filter]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f, rows.filter((row) => {
    const status = row.installation?.status;
    return f === 'all' || (f === 'open' ? !!status && !isClosed(status)
      : f === 'not_started' ? !status && row.contract_status !== 'rejected' : !!status && isClosed(status));
  }).length])) as Record<Filter, number>, [rows]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Solar installations</CardTitle>
        <CardDescription>
          Track each solar and tubewell sale from site survey to handover. Customers see the progress and your note
          in their portal.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="tablist" aria-label="Filter installations" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Button key={f} role="tab" aria-selected={filter === f} size="sm" variant={filter === f ? 'default' : 'outline'}
              onClick={() => setFilter(f)}>
              {FILTER_LABELS[f]} ({counts[f]})
            </Button>
          ))}
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {error && <p role="alert" className="text-sm text-destructive">Could not load installations.</p>}
        {!isLoading && !error && visible.length === 0 && (
          <p className="text-sm text-muted-foreground">No solar contracts in this list.</p>
        )}

        <ul className="space-y-3">
          {visible.map((row) => (
            <InstallationRow
              key={row.contract_id}
              row={row}
              editing={editing === row.contract_id}
              onEdit={() => setEditing(editing === row.contract_id ? null : row.contract_id)}
              onDone={() => setEditing(null)}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function InstallationRow({ row, editing, onEdit, onDone }: {
  row: SolarContractRow; editing: boolean; onEdit: () => void; onDone: () => void;
}) {
  const specs = parseSolarAttributes(row.attributes);
  const steps = installSteps(specs);
  const status = row.installation?.status ?? null;
  return (
    <li className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">{row.product_name}</div>
          <div className="text-xs text-muted-foreground">
            {row.customer?.full_name ?? 'Customer'}{row.customer?.phone ? ` · ${row.customer.phone}` : ''}
            {specs ? ` · ${describeSolar(specs)}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="capitalize">{row.contract_status}</Badge>
          {!(status && isClosed(status)) && (
            <Button size="sm" variant={editing ? 'secondary' : 'outline'} onClick={onEdit} aria-expanded={editing}>
              {status ? 'Update' : 'Start tracking'}
            </Button>
          )}
        </div>
      </div>
      {status
        ? <InstallationProgress steps={steps} installation={row.installation} />
        : <p className="text-sm text-muted-foreground">Tracking not started.</p>}
      {row.installation?.customer_note && (
        <p className="text-sm"><span className="text-muted-foreground">Note to customer:</span> {row.installation.customer_note}</p>
      )}
      {editing && <InstallationEditor row={row} steps={steps} onDone={onDone} />}
    </li>
  );
}

function InstallationEditor({ row, steps, onDone }: { row: SolarContractRow; steps: InstallStatus[]; onDone: () => void }) {
  const save = useSaveInstallation();
  const current = row.installation;
  const netMetering = steps.some((step) => step.startsWith('net_metering'));
  const [status, setStatus] = useState<InstallStatus>(current?.status ?? 'survey_pending');
  const [dates, setDates] = useState<InstallDates>({
    survey_date: current?.survey_date ?? null,
    installed_date: current?.installed_date ?? null,
    net_metering_applied_date: current?.net_metering_applied_date ?? null,
    net_metering_approved_date: current?.net_metering_approved_date ?? null,
    handed_over_date: current?.handed_over_date ?? null,
  });
  const [reference, setReference] = useState(current?.net_metering_reference ?? '');
  const [note, setNote] = useState(current?.customer_note ?? '');
  const [error, setError] = useState<string | null>(null);
  const issues = installationIssues(current?.status ?? null, status, dates, todayInKarachi());

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (issues.length) return;
    setError(null);
    try {
      await save.mutateAsync({
        contractId: row.contract_id,
        status,
        ...dates,
        net_metering_reference: reference.trim() || null,
        customer_note: note.trim() || null,
      });
      onDone();
    } catch (cause) {
      console.error('Installation save failed', cause);
      setError('Could not save. Check the dates and try again.');
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md bg-muted/40 p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1">
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={`status-${row.contract_id}`}>Status</Label>
          <select id={`status-${row.contract_id}`} className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={status} onChange={(e) => setStatus(e.target.value as InstallStatus)}>
            {[...steps, 'cancelled' as const].map((s) => <option key={s} value={s}>{INSTALL_STATUS_LABELS[s]}</option>)}
          </select>
        </div>
        {DATE_FIELDS.filter((d) => netMetering || !d.netMetering).map(({ field, label }) => (
          <div key={field} className="space-y-1">
            <Label htmlFor={`${field}-${row.contract_id}`}>{label}</Label>
            <Input id={`${field}-${row.contract_id}`} type="date" value={dates[field] ?? ''}
              onChange={(e) => setDates({ ...dates, [field]: e.target.value || null })} />
          </div>
        ))}
        {netMetering && (
          <div className="space-y-1">
            <Label htmlFor={`ref-${row.contract_id}`}>Net metering reference</Label>
            <Input id={`ref-${row.contract_id}`} maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`note-${row.contract_id}`}>Note for the customer (shown in their portal)</Label>
        <Input id={`note-${row.contract_id}`} maxLength={500} value={note} placeholder="Installation team visits on Tuesday"
          onChange={(e) => setNote(e.target.value)} />
      </div>
      {issues.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-destructive">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={issues.length > 0 || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save progress'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      {status === 'cancelled' && <p className="text-xs text-muted-foreground">Cancelled installations cannot be reopened.</p>}
    </form>
  );
}
