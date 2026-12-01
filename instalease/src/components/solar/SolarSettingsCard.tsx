'use client';

/**
 * Shop solar sizing assumptions: average tariff, expected generation and the
 * tubewell panel oversize factor. Used by the sizing helper on the application
 * form; owners/admins edit, other staff see the values in use.
 */

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DEFAULT_SOLAR_SETTINGS, useSaveSolarSettings, useSolarSettings, type SolarShopSettings } from '@/hooks/use-solar-operations';
import { estimateSolarSize, tubewellPanelKw } from '@/lib/domain/solar';

const LIMITS = {
  tariffPerUnit: [1, 1000],
  unitsPerKwMonth: [30, 300],
  pumpOversize: [1, 2.5],
} as const;

type Field = keyof typeof LIMITS;

export function parseSolarSettings(draft: Record<Field, string>): Omit<SolarShopSettings, 'custom'> | string {
  const values = {} as Record<Field, number>;
  for (const field of Object.keys(LIMITS) as Field[]) {
    const n = Number(draft[field]);
    const [min, max] = LIMITS[field];
    if (draft[field].trim() === '' || !Number.isFinite(n) || n < min || n > max) {
      return `${LABELS[field]} must be between ${min} and ${max}.`;
    }
    values[field] = n;
  }
  return values;
}

const LABELS: Record<Field, string> = {
  tariffPerUnit: 'Average tariff (Rs per unit)',
  unitsPerKwMonth: 'Generation (units per kW per month)',
  pumpOversize: 'Tubewell panel factor (× pump kW)',
};

export function SolarSettingsCard({ canManage }: { canManage: boolean }) {
  const { data: settings = DEFAULT_SOLAR_SETTINGS } = useSolarSettings();
  const save = useSaveSolarSettings();
  const [draft, setDraft] = useState<Record<Field, string> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const current: Record<Field, string> = draft ?? {
    tariffPerUnit: String(settings.tariffPerUnit),
    unitsPerKwMonth: String(settings.unitsPerKwMonth),
    pumpOversize: String(settings.pumpOversize),
  };
  const parsed = parseSolarSettings(current);
  const preview = typeof parsed === 'string' ? null : {
    home: estimateSolarSize({ monthlyBill: 4_500_000 }, [], parsed),
    pump: tubewellPanelKw(10, parsed.pumpOversize),
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (typeof parsed === 'string') return;
    setMessage(null);
    try {
      await save.mutateAsync(parsed);
      setDraft(null);
      setMessage('Solar sizing saved.');
    } catch (error) {
      console.error('Solar settings save failed', error);
      setMessage('Could not save. Check the values and your permissions.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Solar sizing</CardTitle>
        <CardDescription>
          Used to suggest a system from a customer&apos;s bill or pump horsepower.
          {settings.custom ? ' Your shop\'s values are in use.' : ' Using default values until you save your own.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {(Object.keys(LABELS) as Field[]).map((field) => (
              <div key={field} className="space-y-1">
                <Label htmlFor={`solar-${field}`}>{LABELS[field]}</Label>
                <Input
                  id={`solar-${field}`}
                  inputMode="decimal"
                  value={current[field]}
                  disabled={!canManage}
                  onChange={(e) => setDraft({ ...current, [field]: e.target.value })}
                />
              </div>
            ))}
          </div>
          {typeof parsed === 'string'
            ? <p className="text-sm text-destructive">{parsed}</p>
            : preview?.home && (
              <p className="text-sm text-muted-foreground">
                With these values a Rs 45,000 bill ≈ {preview.home.unitsPerMonth.toLocaleString('en-PK')} units ≈{' '}
                {preview.home.requiredKw} kW, and a 10 HP pump needs ≈ {preview.pump} kW of panels.
              </p>
            )}
          {canManage && (
            <Button type="submit" disabled={typeof parsed === 'string' || !draft || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save solar sizing'}
            </Button>
          )}
          {message && <p role="status" className="text-sm">{message}</p>}
        </form>
      </CardContent>
    </Card>
  );
}
