/**
 * Home appliance specs stored in `products.attributes` for the 'appliance'
 * category: what the item is, its size, and the details customers ask about
 * (inverter, runs on solar/DC, warranty, what is or isn't included).
 * All fields are optional so older products stay valid.
 */

export const APPLIANCE_TYPES = [
  'refrigerator', 'deep_freezer', 'washing_machine', 'air_conditioner', 'air_cooler', 'fan',
  'microwave', 'water_dispenser', 'led_tv', 'other',
] as const;
export type ApplianceType = (typeof APPLIANCE_TYPES)[number];

export const APPLIANCE_TYPE_LABELS: Record<ApplianceType, string> = {
  refrigerator: 'Refrigerator',
  deep_freezer: 'Deep freezer',
  washing_machine: 'Washing machine',
  air_conditioner: 'Air conditioner',
  air_cooler: 'Air cooler',
  fan: 'Fan',
  microwave: 'Microwave oven',
  water_dispenser: 'Water dispenser',
  led_tv: 'LED TV',
  other: 'Other appliance',
};

export interface ApplianceAttributes {
  appliance_type: ApplianceType;
  /** e.g. "12 cu ft", "8 kg", "1.5 ton", "70 L tank". */
  capacity?: string;
  inverter?: boolean;
  /** Runs on AC and DC (solar/battery). */
  ac_dc?: boolean;
  /** e.g. "10-year compressor". */
  warranty?: string;
  /** Inclusions and exclusions, e.g. "Stand sold separately". */
  notes?: string;
}

const text = (value: unknown, max: number) =>
  (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

/** Validate stored/imported appliance specs; null when there are none or they are invalid. */
export function parseApplianceAttributes(value: unknown): ApplianceAttributes | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!APPLIANCE_TYPES.includes(v.appliance_type as ApplianceType)) return null;
  const capacity = text(v.capacity, 60);
  const warranty = text(v.warranty, 120);
  const notes = text(v.notes, 300);
  return {
    appliance_type: v.appliance_type as ApplianceType,
    ...(capacity ? { capacity } : {}),
    ...(v.inverter === true ? { inverter: true } : {}),
    ...(v.ac_dc === true ? { ac_dc: true } : {}),
    ...(warranty ? { warranty } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** One-line description, e.g. "Refrigerator, 12 cu ft, inverter". */
export function describeAppliance(specs: ApplianceAttributes): string {
  const parts: string[] = [APPLIANCE_TYPE_LABELS[specs.appliance_type]];
  if (specs.capacity) parts.push(specs.capacity);
  if (specs.inverter) parts.push('inverter');
  if (specs.ac_dc) parts.push('AC/DC (solar compatible)');
  return parts.join(', ');
}

/** Customer-facing notes: warranty, inclusions, and solar compatibility for coolers/fans. */
export function applianceNotes(specs: ApplianceAttributes): string[] {
  const notes: string[] = [];
  if (specs.warranty) notes.push(`Warranty: ${specs.warranty}.`);
  if (specs.notes) notes.push(specs.notes);
  if ((specs.appliance_type === 'air_cooler' || specs.appliance_type === 'fan') && !specs.ac_dc) {
    notes.push('AC-only model: it will not run directly on solar/DC without an inverter.');
  }
  return notes;
}
