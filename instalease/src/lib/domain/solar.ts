/**
 * Solar systems on installments: product specs, bill-to-size estimate and
 * site/eligibility notes.
 *
 * Sizing uses two shop-configurable assumptions, never hidden constants:
 *   units/month  = monthly bill ÷ average tariff (Rs per unit)
 *   size (kW)    = units/month ÷ expected generation (units per kW per month)
 * Results are estimates for a sales conversation; a site survey decides.
 */

import type { Paisa } from './installments';

export const SOLAR_SYSTEM_TYPES = ['on_grid', 'hybrid', 'off_grid'] as const;
export type SolarSystemType = (typeof SOLAR_SYSTEM_TYPES)[number];

export const SOLAR_TYPE_LABELS: Record<SolarSystemType, string> = {
  on_grid: 'On-grid (net metering)',
  hybrid: 'Hybrid (with battery backup)',
  off_grid: 'Off-grid',
};

export interface SolarAttributes {
  system_size_kw: number;
  system_type: SolarSystemType;
  net_metering_included: boolean;
  battery_included: boolean;
  /** Shadow-free roof area needed, square feet. */
  roof_area_sqft?: number;
  /** Typical load the system is sized for, e.g. "2 ACs, fridge, fans". */
  ideal_load?: string;
}

/** Validate stored/imported solar specs; null when invalid. */
export function parseSolarAttributes(value: unknown): SolarAttributes | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const size = Number(v.system_size_kw);
  if (!Number.isFinite(size) || size <= 0 || size > 1000 || Math.round(size * 100) !== size * 100) return null;
  if (!SOLAR_SYSTEM_TYPES.includes(v.system_type as SolarSystemType)) return null;
  const roof = v.roof_area_sqft === undefined || v.roof_area_sqft === null || v.roof_area_sqft === ''
    ? undefined : Number(v.roof_area_sqft);
  if (roof !== undefined && (!Number.isInteger(roof) || roof <= 0 || roof > 1_000_000)) return null;
  const load = typeof v.ideal_load === 'string' && v.ideal_load.trim() ? v.ideal_load.trim().slice(0, 300) : undefined;
  return {
    system_size_kw: size,
    system_type: v.system_type as SolarSystemType,
    net_metering_included: v.net_metering_included === true,
    battery_included: v.battery_included === true,
    ...(roof !== undefined ? { roof_area_sqft: roof } : {}),
    ...(load ? { ideal_load: load } : {}),
  };
}

// ---------------------------------------------------------------------------
// Sizing
// ---------------------------------------------------------------------------

export interface SizingAssumptions {
  /** Average all-in tariff, Rs per unit (kWh). */
  tariffPerUnit: number;
  /** Expected generation, units (kWh) per installed kW per month. */
  unitsPerKwMonth: number;
}

/**
 * Starting assumptions only — shops should set their own. A Rs 45,000 bill at
 * Rs 55/unit ≈ 818 units; at 120 units/kW/month that is ≈ 6.8 kW.
 */
export const DEFAULT_SIZING: SizingAssumptions = { tariffPerUnit: 55, unitsPerKwMonth: 120 };

export interface SizingEstimate {
  unitsPerMonth: number;
  requiredKw: number;
  /** Smallest listed size that covers the requirement, if any. */
  recommendedKw: number | null;
}

/** Estimate system size from a monthly bill (paisa) or monthly units. */
export function estimateSolarSize(
  input: { monthlyBill?: Paisa; monthlyUnits?: number },
  availableSizesKw: readonly number[],
  assumptions: SizingAssumptions = DEFAULT_SIZING,
): SizingEstimate | null {
  if (!(assumptions.tariffPerUnit > 0) || !(assumptions.unitsPerKwMonth > 0)) return null;
  const units = input.monthlyUnits !== undefined
    ? input.monthlyUnits
    : input.monthlyBill !== undefined ? input.monthlyBill / 100 / assumptions.tariffPerUnit : NaN;
  if (!Number.isFinite(units) || units <= 0) return null;
  const requiredKw = Math.round((units / assumptions.unitsPerKwMonth) * 10) / 10;
  const sizes = [...new Set(availableSizesKw)].sort((a, b) => a - b);
  return {
    unitsPerMonth: Math.round(units),
    requiredKw,
    recommendedKw: sizes.find((size) => size >= requiredKw) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Site and eligibility
// ---------------------------------------------------------------------------

export type MeterPhase = 'single' | 'three' | 'unknown';
export type Occupancy = 'owner' | 'tenant' | 'unknown';

export interface SolarSite {
  meterPhase: MeterPhase;
  occupancy: Occupancy;
}

export interface SolarNotes {
  /** Things that block this plan or system for this site. */
  blockers: string[];
  /** Things the customer must know or do (disclosures, extra steps). */
  notes: string[];
}

/**
 * Site checks for a solar quote. `bankFinanced` plans (partner bank) need
 * property ownership; net metering needs a three-phase connection.
 */
export function solarSiteNotes(
  specs: SolarAttributes,
  site: SolarSite,
  options: { bankFinanced?: boolean } = {},
): SolarNotes {
  const blockers: string[] = [];
  const notes: string[] = [];

  if (specs.net_metering_included) {
    if (site.meterPhase === 'single') {
      notes.push('Net metering needs a three-phase connection: apply for a meter upgrade first (extra time and cost).');
    } else if (site.meterPhase === 'unknown') {
      notes.push('Check the meter: net metering needs a three-phase connection.');
    }
    notes.push('Net-metering (green meter) approval by the distribution company takes weeks; savings start after approval.');
  }
  if (specs.system_type === 'on_grid' && !specs.battery_included) {
    notes.push('On-grid systems switch off during load-shedding unless a battery or UPS is added.');
  }
  if (specs.roof_area_sqft) {
    notes.push(`Needs about ${specs.roof_area_sqft.toLocaleString('en-PK')} sq ft of shadow-free roof.`);
  }
  if (site.occupancy === 'tenant') {
    if (options.bankFinanced) blockers.push('Bank financing requires property ownership.');
    notes.push('Tenant: a landlord NOC is required; consider a portable/frame-mounted hybrid system.');
  } else if (site.occupancy === 'unknown') {
    notes.push('Confirm property ownership (or a landlord NOC) before the site survey.');
  }
  return { blockers, notes };
}

/** One-line description of a solar system for lists and the assistant export. */
export function describeSolar(specs: SolarAttributes): string {
  const parts = [`${specs.system_size_kw} kW`, SOLAR_TYPE_LABELS[specs.system_type]];
  if (specs.battery_included) parts.push('battery included');
  if (specs.net_metering_included) parts.push('net metering included');
  return parts.join(', ');
}
