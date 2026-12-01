'use client';

/**
 * Solar sizing helper.
 * - Rooftop: monthly bill (Rs) or units → estimated size → the smallest listed
 *   rooftop system that covers it.
 * - Tubewell: pump horsepower → listed tubewell systems with at least that HP.
 * Uses the stated assumptions only; a site survey decides the final system.
 */

import { useState } from 'react';
import { parsePkr, formatPkr } from '@/lib/domain/installments';
import { dbMoneyToPaisa } from '@/lib/domain/balances';
import type { Product } from '@/lib/domain/financing-plans';
import {
  DEFAULT_SIZING,
  describeSolar,
  estimateSolarSize,
  isTubewell,
  parseSolarAttributes,
  tubewellPanelKw,
  TUBEWELL_OVERSIZE,
  type SizingAssumptions,
  type SolarAttributes,
} from '@/lib/domain/solar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Mode = 'bill' | 'units' | 'pump';
type Row = { product: Product; specs: SolarAttributes };

export function SolarSizing({ products, onSelect, settings = { ...DEFAULT_SIZING, pumpOversize: TUBEWELL_OVERSIZE } }: {
  products: readonly Product[];
  onSelect: (productId: string) => void;
  /** The shop's own assumptions; defaults when it has not set them. */
  settings?: SizingAssumptions & { pumpOversize: number };
}) {
  const [mode, setMode] = useState<Mode>('bill');
  const [value, setValue] = useState('');

  const solar: Row[] = products.flatMap((product) => {
    const specs = parseSolarAttributes(product.attributes);
    return specs ? [{ product, specs }] : [];
  });
  const rooftop = solar.filter((row) => !isTubewell(row.specs));
  const pumps = solar.filter((row) => isTubewell(row.specs));
  if (solar.length === 0) return null;

  const modes: { value: Mode; label: string }[] = [
    ...(rooftop.length ? [{ value: 'bill' as const, label: 'Monthly bill (Rs)' }, { value: 'units' as const, label: 'Monthly units' }] : []),
    ...(pumps.length ? [{ value: 'pump' as const, label: 'Tubewell pump (HP)' }] : []),
  ];
  const activeMode = modes.some((m) => m.value === mode) ? mode : modes[0].value;
  const pumpHp = (row: Row) => row.specs.tubewell?.pump_hp ?? 0;

  let summary: string | null = null;
  let matches: Row[] = [];
  let invalid = false;
  if (value !== '' && activeMode === 'pump') {
    const hp = Number(value);
    if (!(hp > 0 && hp <= 200)) invalid = true;
    else {
      summary = `A ${hp} HP pump needs about ${tubewellPanelKw(hp, settings.pumpOversize)} kW of panels.`;
      const fitting = pumps.filter((row) => pumpHp(row) >= hp).sort((a, b) => pumpHp(a) - pumpHp(b));
      matches = fitting.filter((row) => pumpHp(row) === pumpHp(fitting[0] ?? row));
    }
  } else if (value !== '') {
    const estimate = estimateSolarSize(
      activeMode === 'bill'
        ? { monthlyBill: parsePkr(value) ?? 0 }
        : { monthlyUnits: /^\d{1,6}$/.test(value) ? Number(value) : undefined },
      rooftop.map((row) => row.specs.system_size_kw),
      settings,
    );
    if (!estimate) invalid = true;
    else {
      summary = `About ${estimate.unitsPerMonth.toLocaleString('en-PK')} units a month → about ${estimate.requiredKw} kW needed.`;
      matches = rooftop.filter((row) => row.specs.system_size_kw === estimate.recommendedKw);
    }
  }

  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Size a solar system</legend>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="solar_sizing_mode">Size from</Label>
          <select
            id="solar_sizing_mode"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={activeMode}
            onChange={(event) => { setMode(event.target.value as Mode); setValue(''); }}
          >
            {modes.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="solar_sizing_value">
            {activeMode === 'bill' ? 'Bill amount (Rs)' : activeMode === 'units' ? 'Units per month' : 'Pump horsepower'}
          </Label>
          <Input
            id="solar_sizing_value"
            inputMode="decimal"
            className="w-40"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={activeMode === 'bill' ? '45000' : activeMode === 'units' ? '800' : '10'}
          />
        </div>
      </div>

      {summary && (
        <div className="space-y-1 text-sm">
          <p>{summary}</p>
          {matches.length > 0 ? matches.map(({ product, specs }) => (
            <div key={product.product_id} className="flex items-center justify-between gap-2">
              <span>
                Suggested: {product.name} ({describeSolar(specs)}) – {formatPkr(dbMoneyToPaisa(product.cash_price))} cash
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => onSelect(product.product_id)}>
                Select
              </Button>
            </div>
          )) : (
            <p className="text-destructive">No listed system is large enough; quote a custom system after a survey.</p>
          )}
        </div>
      )}
      {invalid && <p className="text-sm text-destructive">Enter a positive amount.</p>}
      <p className="text-xs text-muted-foreground">
        {activeMode === 'pump'
          ? `Assumes panels of about ${settings.pumpOversize}× the pump's kW (1 HP = 0.746 kW); the installer confirms bore depth, head and water level.`
          : `Estimate assumes Rs ${settings.tariffPerUnit} per unit and ${settings.unitsPerKwMonth} units per kW per month; a site survey confirms the size, roof space and shading.`}
      </p>
    </fieldset>
  );
}
