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

/** Home/business rooftop system, or a solar tubewell (water pump). */
export const SOLAR_APPLICATIONS = ['home', 'tubewell'] as const;
export type SolarApplication = (typeof SOLAR_APPLICATIONS)[number];

/** Pump motor: submersible (in the bore), monoblock (surface centrifugal) or turbine (deep well, shaft-driven). */
export const PUMP_MOTOR_TYPES = ['submersible', 'monoblock', 'turbine'] as const;
export type PumpMotorType = (typeof PUMP_MOTOR_TYPES)[number];
export const PUMP_MOTOR_LABELS: Record<PumpMotorType, string> = {
  submersible: 'Submersible',
  monoblock: 'Monoblock (surface)',
  turbine: 'Turbine (deep well)',
};

/** AC motors run from panels through a VFD (solar pump inverter); DC/BLDC pumps use their own controller. */
export const PUMP_SUPPLIES = ['ac', 'dc'] as const;
export type PumpSupply = (typeof PUMP_SUPPLIES)[number];

export interface TubewellSpecs {
  pump_hp: number;
  motor_type: PumpMotorType;
  motor_supply: PumpSupply;
  vfd_included: boolean;
  pump_brand?: string;
  vfd_brand?: string;
  /** Pump cable (wire) included, metres. */
  cable_meters?: number;
  /** Rated head (water depth plus lift), feet. */
  max_head_ft?: number;
}

export interface SolarAttributes {
  system_size_kw: number;
  system_type: SolarSystemType;
  net_metering_included: boolean;
  battery_included: boolean;
  /** Shadow-free roof area needed, square feet. */
  roof_area_sqft?: number;
  /** Typical load the system is sized for, e.g. "2 ACs, fridge, fans". */
  ideal_load?: string;
  /** Default 'home'. */
  application?: SolarApplication;
  /** Required when application is 'tubewell'. */
  tubewell?: TubewellSpecs;
}

const optionalText = (value: unknown) =>
  (typeof value === 'string' && value.trim() ? value.trim().slice(0, 100) : undefined);
/** undefined when blank, null when invalid. */
const optionalWhole = (value: unknown): number | undefined | null => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 100_000 ? n : null;
};

function parseTubewell(value: unknown): TubewellSpecs | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const hp = Number(v.pump_hp);
  if (!Number.isFinite(hp) || hp <= 0 || hp > 200 || Math.round(hp * 100) !== hp * 100) return null;
  if (!PUMP_MOTOR_TYPES.includes(v.motor_type as PumpMotorType)) return null;
  if (!PUMP_SUPPLIES.includes(v.motor_supply as PumpSupply)) return null;
  const cable = optionalWhole(v.cable_meters);
  const head = optionalWhole(v.max_head_ft);
  if (cable === null || head === null) return null;
  const pumpBrand = optionalText(v.pump_brand);
  const vfdBrand = optionalText(v.vfd_brand);
  return {
    pump_hp: hp,
    motor_type: v.motor_type as PumpMotorType,
    motor_supply: v.motor_supply as PumpSupply,
    vfd_included: v.vfd_included === true,
    ...(pumpBrand ? { pump_brand: pumpBrand } : {}),
    ...(vfdBrand ? { vfd_brand: vfdBrand } : {}),
    ...(cable !== undefined ? { cable_meters: cable } : {}),
    ...(head !== undefined ? { max_head_ft: head } : {}),
  };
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
  const application = v.application === undefined || v.application === null || v.application === ''
    ? 'home' : v.application;
  if (!SOLAR_APPLICATIONS.includes(application as SolarApplication)) return null;
  const tubewell = application === 'tubewell' ? parseTubewell(v.tubewell) : null;
  if (application === 'tubewell' && !tubewell) return null;
  return {
    system_size_kw: size,
    system_type: v.system_type as SolarSystemType,
    net_metering_included: v.net_metering_included === true,
    battery_included: v.battery_included === true,
    ...(roof !== undefined ? { roof_area_sqft: roof } : {}),
    ...(load ? { ideal_load: load } : {}),
    ...(tubewell ? { application: 'tubewell' as const, tubewell } : {}),
  };
}

/** True for solar tubewell (pump) systems. */
export const isTubewell = (specs: SolarAttributes): specs is SolarAttributes & { tubewell: TubewellSpecs } =>
  specs.application === 'tubewell' && !!specs.tubewell;

/**
 * Panel array a pump needs: HP × 0.746 kW × oversize factor. Pumps start under
 * load and panels rarely give rated output, so arrays are oversized; 1.3 is a
 * starting assumption the installer confirms.
 */
export const TUBEWELL_OVERSIZE = 1.3;
export function tubewellPanelKw(pumpHp: number, oversize = TUBEWELL_OVERSIZE): number {
  return Math.round(pumpHp * 0.746 * oversize * 10) / 10;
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

/** Rooftop systems need the meter and occupancy; tubewells only land occupancy. */
export function solarSiteComplete(specs: SolarAttributes, site: SolarSite | undefined): site is SolarSite {
  if (!site || site.occupancy === 'unknown') return false;
  return isTubewell(specs) || site.meterPhase !== 'unknown';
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
  options: { bankFinanced?: boolean; pumpOversize?: number } = {},
): SolarNotes {
  const blockers: string[] = [];
  const notes: string[] = [];

  if (isTubewell(specs)) {
    const pump = specs.tubewell;
    if (pump.motor_supply === 'ac' && !pump.vfd_included) {
      blockers.push('An AC pump motor needs a VFD (solar pump inverter) to run on panels; add one to the system first.');
    }
    if (specs.system_size_kw < tubewellPanelKw(pump.pump_hp, 1.1)) {
      notes.push(`Panels (${specs.system_size_kw} kW) look small for a ${pump.pump_hp} HP pump; about ${tubewellPanelKw(pump.pump_hp, options.pumpOversize)} kW is typical.`);
    }
    notes.push('Pumps on solar only in daylight; output drops on cloudy days and winter mornings.');
    if (pump.motor_type !== 'monoblock') {
      notes.push(pump.cable_meters
        ? `Includes ${pump.cable_meters} m of pump cable; confirm it reaches the pump depth.`
        : 'Pump cable is not included; quote it to the bore depth.');
    }
    if (pump.max_head_ft) notes.push(`Rated for about ${pump.max_head_ft} ft head; confirm the water level at the site.`);
    if (site.occupancy === 'tenant') {
      if (options.bankFinanced) blockers.push('Bank financing requires land ownership.');
      notes.push('Leased land: get the landowner\'s written consent and keep the lease for the contract term.');
    } else if (site.occupancy === 'unknown') {
      notes.push('Confirm land ownership (fard) or a lease before the site survey.');
    }
    return { blockers, notes };
  }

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
  if (isTubewell(specs)) {
    const pump = specs.tubewell;
    const pumpParts = [
      `${pump.pump_hp} HP ${PUMP_MOTOR_LABELS[pump.motor_type].toLowerCase()} ${pump.motor_supply.toUpperCase()} pump`,
      `${specs.system_size_kw} kW panels`,
      pump.motor_supply === 'dc' ? 'DC controller' : pump.vfd_included ? 'VFD included' : 'no VFD',
    ];
    if (pump.pump_brand) pumpParts.push(`pump: ${pump.pump_brand}`);
    if (pump.vfd_brand) pumpParts.push(`VFD: ${pump.vfd_brand}`);
    if (pump.cable_meters) pumpParts.push(`${pump.cable_meters} m cable`);
    return pumpParts.join(', ');
  }
  const parts = [`${specs.system_size_kw} kW`, SOLAR_TYPE_LABELS[specs.system_type]];
  if (specs.battery_included) parts.push('battery included');
  if (specs.net_metering_included) parts.push('net metering included');
  return parts.join(', ');
}
