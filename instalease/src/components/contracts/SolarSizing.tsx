'use client';

/**
 * Solar sizing helper: monthly bill (Rs) or units → estimated system size →
 * the smallest listed solar product that covers it. Uses the stated
 * assumptions only; a site survey decides the final size.
 */

import { useState } from 'react';
import { parsePkr, formatPkr } from '@/lib/domain/installments';
import { dbMoneyToPaisa } from '@/lib/domain/balances';
import type { Product } from '@/lib/domain/financing-plans';
import { DEFAULT_SIZING, describeSolar, estimateSolarSize, parseSolarAttributes } from '@/lib/domain/solar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function SolarSizing({ products, onSelect }: {
  products: readonly Product[];
  onSelect: (productId: string) => void;
}) {
  const [mode, setMode] = useState<'bill' | 'units'>('bill');
  const [value, setValue] = useState('');

  const solar = products
    .map((product) => ({ product, specs: parseSolarAttributes(product.attributes) }))
    .filter((row): row is { product: Product; specs: NonNullable<typeof row.specs> } => !!row.specs);
  if (solar.length === 0) return null;

  const sizes = solar.map((row) => row.specs.system_size_kw);
  const bill = mode === 'bill' ? parsePkr(value) : null;
  const units = mode === 'units' && /^\d{1,6}$/.test(value) ? Number(value) : undefined;
  const estimate = value
    ? estimateSolarSize(mode === 'bill' ? { monthlyBill: bill ?? 0 } : { monthlyUnits: units }, sizes)
    : null;
  const matches = estimate?.recommendedKw
    ? solar.filter((row) => row.specs.system_size_kw === estimate.recommendedKw)
    : [];

  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Size a solar system from the electricity bill</legend>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="solar_sizing_mode">Size from</Label>
          <select
            id="solar_sizing_mode"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={mode}
            onChange={(event) => { setMode(event.target.value as 'bill' | 'units'); setValue(''); }}
          >
            <option value="bill">Monthly bill (Rs)</option>
            <option value="units">Monthly units</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="solar_sizing_value">{mode === 'bill' ? 'Bill amount (Rs)' : 'Units per month'}</Label>
          <Input
            id="solar_sizing_value"
            inputMode="decimal"
            className="w-40"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={mode === 'bill' ? '45000' : '800'}
          />
        </div>
      </div>

      {estimate && (
        <div className="space-y-1 text-sm">
          <p>
            About {estimate.unitsPerMonth.toLocaleString('en-PK')} units a month → about {estimate.requiredKw} kW needed.
          </p>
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
      {value !== '' && !estimate && <p className="text-sm text-destructive">Enter a positive amount.</p>}
      <p className="text-xs text-muted-foreground">
        Estimate assumes Rs {DEFAULT_SIZING.tariffPerUnit} per unit and {DEFAULT_SIZING.unitsPerKwMonth} units per kW per
        month; a site survey confirms the size, roof space and shading.
      </p>
    </fieldset>
  );
}
