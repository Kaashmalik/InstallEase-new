/**
 * Catalogue import (CSV) and AI-agent export (JSON).
 *
 * Import: a shop loads products and installment price lists it is licensed to
 * use (its own price sheet, or a dataset whose licence allows it). Columns:
 *
 *   name, brand, category, cash_price, pta_status, one_time_charges,
 *   one_time_charges_label, price_3, price_6, price_9, price_12, ...
 *
 * Solar rows also need `system_size_kw` and `system_type` (on_grid, hybrid,
 * off_grid); optional `net_metering_included`, `battery_included` (yes/no),
 * `roof_area_sqft` and `ideal_load`. Solar tubewells: `solar_use` = tubewell,
 * `pump_hp`, `motor_type` (submersible, monoblock, turbine), `motor_supply`
 * (ac, dc), `vfd_included`, `pump_brand`, `vfd_brand`, `cable_meters`,
 * `max_head_ft`.
 *
 * Appliance rows may add `appliance_type` (refrigerator, washing_machine,
 * air_cooler …), `capacity`, `inverter`, `ac_dc`, `warranty`, `product_notes`.
 *
 * Any `price_<months>` column (1–60) becomes a price-list row. Only `name`,
 * `category` and `cash_price` are required. Every row is validated; invalid
 * rows are reported with their line number and never imported.
 *
 * Export: one record per active product × applicable plan with every tenure
 * quoted at the plan's minimum advance, plus verification requirements and
 * edge cases (PTA status, one-time charges, Islamic mode). Intended as
 * grounding data for a chat/voice assistant, so it only contains what the
 * shop has configured — never invented prices.
 */

import { formatPkr, parsePkr, type Paisa } from './installments';
import {
  describePlan,
  minimumAdvanceFor,
  PARTNER_BANK_NOTICE,
  planOptions,
  planProductIssues,
  postDatedChequesRequired,
  plansForCategory,
  priceListLookup,
  productDealFields,
  PRODUCT_CATEGORIES,
  PTA_STATUSES,
  type FinancingPlan,
  type Product,
  type ProductCategory,
  type ProductInstallmentPrice,
  type PtaStatus,
} from './financing-plans';
import { describeSolar, parseSolarAttributes, solarSiteNotes, type SolarAttributes } from './solar';
import { APPLIANCE_TYPES, parseApplianceAttributes, type ApplianceAttributes } from './appliances';
import { productSpecs } from './product-specs';

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** RFC 4180-style CSV: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

export interface ImportedProduct {
  line: number;
  name: string;
  brand: string | null;
  category: ProductCategory;
  cashPrice: Paisa;
  ptaStatus: PtaStatus;
  oneTimeCharges: Paisa;
  oneTimeChargesLabel: string | null;
  /** Solar or appliance specs; null when none. */
  attributes: SolarAttributes | ApplianceAttributes | null;
  /** months → installment price (paisa). */
  prices: { months: number; installmentPrice: Paisa }[];
}

export interface ImportResult {
  products: ImportedProduct[];
  errors: { line: number; message: string }[];
}

const MAX_IMPORT_ROWS = 2000;

export function parseCatalogCsv(text: string): ImportResult {
  const [header, ...rows] = parseCsv(text.replace(/^﻿/, ''));
  const errors: ImportResult['errors'] = [];
  if (!header) return { products: [], errors: [{ line: 1, message: 'The file is empty.' }] };

  const columns = header.map((name) => name.trim().toLowerCase());
  const index = (name: string) => columns.indexOf(name);
  for (const required of ['name', 'category', 'cash_price']) {
    if (index(required) < 0) errors.push({ line: 1, message: `Missing column: ${required}` });
  }
  if (errors.length) return { products: [], errors };
  if (rows.length > MAX_IMPORT_ROWS) {
    return { products: [], errors: [{ line: 1, message: `Import at most ${MAX_IMPORT_ROWS} rows at a time.` }] };
  }

  const priceColumns = columns
    .map((name, position) => ({ position, months: /^price_(\d{1,2})$/.exec(name)?.[1] }))
    .filter((column): column is { position: number; months: string } => !!column.months)
    .map(({ position, months }) => ({ position, months: Number(months) }))
    .filter(({ months }) => months >= 1 && months <= 60);

  const products: ImportedProduct[] = [];
  const seen = new Set<string>();
  rows.forEach((cells, rowIndex) => {
    const line = rowIndex + 2;
    const cell = (name: string) => (index(name) >= 0 ? (cells[index(name)] ?? '').trim() : '');
    const problems: string[] = [];

    const name = cell('name');
    if (name.length < 2 || name.length > 200) problems.push('name must be 2–200 characters');
    const key = name.toLowerCase();
    if (seen.has(key)) problems.push('duplicate product name in this file');

    const category = cell('category').toLowerCase() as ProductCategory;
    if (!PRODUCT_CATEGORIES.includes(category)) problems.push(`category must be one of ${PRODUCT_CATEGORIES.join(', ')}`);

    const cashPrice = parsePkr(cell('cash_price'));
    if (!cashPrice) problems.push('cash_price must be a positive amount');

    const ptaText = cell('pta_status').toLowerCase() || (category === 'mobile' ? '' : 'not_applicable');
    if (category === 'mobile' && !ptaText) problems.push('pta_status is required for mobiles (approved or non_pta)');
    const ptaStatus = (ptaText || 'not_applicable') as PtaStatus;
    if (ptaText && !PTA_STATUSES.includes(ptaStatus)) problems.push(`pta_status must be one of ${PTA_STATUSES.join(', ')}`);

    const oneTimeCharges = cell('one_time_charges') ? parsePkr(cell('one_time_charges')) : 0;
    if (oneTimeCharges === null) problems.push('one_time_charges must be an amount');

    const yes = (text: string) => ['yes', 'y', 'true', '1'].includes(text.toLowerCase());
    let attributes: SolarAttributes | ApplianceAttributes | null = null;
    if (category === 'solar') {
      const tubewell = cell('solar_use').toLowerCase() === 'tubewell';
      attributes = parseSolarAttributes({
        system_size_kw: cell('system_size_kw') === '' ? NaN : Number(cell('system_size_kw')),
        system_type: cell('system_type').toLowerCase() || (tubewell ? 'off_grid' : ''),
        net_metering_included: yes(cell('net_metering_included')),
        battery_included: yes(cell('battery_included')),
        roof_area_sqft: cell('roof_area_sqft'),
        ideal_load: cell('ideal_load'),
        application: cell('solar_use').toLowerCase() || 'home',
        tubewell: tubewell ? {
          pump_hp: cell('pump_hp') === '' ? NaN : Number(cell('pump_hp')),
          motor_type: cell('motor_type').toLowerCase(),
          motor_supply: cell('motor_supply').toLowerCase() || 'ac',
          vfd_included: yes(cell('vfd_included')),
          pump_brand: cell('pump_brand'),
          vfd_brand: cell('vfd_brand'),
          cable_meters: cell('cable_meters'),
          max_head_ft: cell('max_head_ft'),
        } : undefined,
      });
      if (!attributes) {
        problems.push(tubewell
          ? 'tubewell rows need system_size_kw, pump_hp (> 0) and motor_type (submersible, monoblock, turbine); motor_supply is ac or dc'
          : 'solar rows need system_size_kw (> 0) and system_type (on_grid, hybrid, off_grid); roof_area_sqft must be a whole number');
      }
    } else if (category === 'appliance' && cell('appliance_type')) {
      attributes = parseApplianceAttributes({
        appliance_type: cell('appliance_type').toLowerCase(),
        capacity: cell('capacity'),
        inverter: yes(cell('inverter')),
        ac_dc: yes(cell('ac_dc')),
        warranty: cell('warranty'),
        notes: cell('product_notes'),
      });
      if (!attributes) problems.push(`appliance_type must be one of ${APPLIANCE_TYPES.join(', ')}`);
    }

    const prices: ImportedProduct['prices'] = [];
    for (const { position, months } of priceColumns) {
      const value = (cells[position] ?? '').trim();
      if (!value) continue;
      const installmentPrice = parsePkr(value);
      if (!installmentPrice) problems.push(`price_${months} must be an amount`);
      else if (cashPrice && installmentPrice < cashPrice) problems.push(`price_${months} is below the cash price`);
      else prices.push({ months, installmentPrice });
    }

    if (problems.length) {
      errors.push({ line, message: problems.join('; ') });
      return;
    }
    seen.add(key);
    products.push({
      line,
      name,
      brand: cell('brand') || null,
      category,
      cashPrice: cashPrice as Paisa,
      ptaStatus,
      oneTimeCharges: oneTimeCharges as Paisa,
      oneTimeChargesLabel: cell('one_time_charges_label') || null,
      attributes,
      prices,
    });
  });
  return { products, errors };
}

export const CATALOG_CSV_TEMPLATE = [
  'name,brand,category,cash_price,pta_status,one_time_charges,one_time_charges_label,system_size_kw,system_type,net_metering_included,battery_included,roof_area_sqft,ideal_load,price_3,price_6,price_9,price_12',
  'Redmi 15C,Xiaomi,mobile,32000,approved,0,,,,,,,,38000,45000,48000,52000',
  'Honda CD 70,Honda,motorcycle,165000,not_applicable,3500,Registration and number plate,,,,,,,,,,',
  '"5 kW hybrid solar",,solar,820000,not_applicable,0,,5,hybrid,yes,yes,350,"2 ACs, fridge, fans",,,,917200',
].join('\n');

// ---------------------------------------------------------------------------
// AI-agent export
// ---------------------------------------------------------------------------

export interface AgentTenureOption {
  months: number;
  monthly: string;
  final: string;
  totalOnInstallments: string;
  markup: string;
  dueAtSigning: string;
}

export interface AgentCatalogRecord {
  product: string;
  brand: string | null;
  category: ProductCategory;
  cashPrice: string;
  ptaStatus: PtaStatus;
  oneTimeCharges: string | null;
  /** Solar only: system description. */
  solar: string | null;
  /** Product details (appliance type and size, solar system, handset status). */
  details: string | null;
  plan: string;
  /** 'shop' contracts, or 'partner_bank' (quote and referral only). */
  financedBy: FinancingPlan['financed_by'];
  pricing: string;
  islamic: boolean;
  minimumAdvance: string;
  verification: { guarantors: number; documents: string[]; postDatedCheques: number };
  tenures: AgentTenureOption[];
  notes: string[];
}

/** Grounding records for a shop assistant, quoted at each plan's minimum advance. */
export function buildAgentCatalog(
  products: readonly Product[],
  plans: readonly FinancingPlan[],
  prices: readonly ProductInstallmentPrice[],
  firstDueDate: string,
): AgentCatalogRecord[] {
  const records: AgentCatalogRecord[] = [];
  for (const product of products.filter((p) => p.is_active)) {
    const fields = productDealFields(product);
    for (const plan of plansForCategory(plans, product.category)) {
      if (planProductIssues(plan, product).length) continue;
      const advance = minimumAdvanceFor(plan, fields.cashPrice);
      const options = planOptions(
        plan,
        { ...fields, advance: { mode: 'amount', amount: advance }, firstDueDate },
        (months) => priceListLookup(prices, product.product_id, months),
      );
      const tenures = options.flatMap(({ installmentCount, result }) => (result.ok ? [{
        months: installmentCount,
        monthly: formatPkr(result.quote.regularInstallment),
        final: formatPkr(result.quote.finalInstallment),
        totalOnInstallments: formatPkr(result.quote.installmentPrice),
        markup: formatPkr(result.quote.charge),
        dueAtSigning: formatPkr(result.quote.dueAtSigning),
      }] : []));
      if (!tenures.length) continue;

      const notes: string[] = ['Quoted at the minimum advance; a larger advance lowers the monthly installment.'];
      if (product.category === 'mobile') notes.push(product.pta_status === 'approved' ? 'PTA approved handset.' : 'Non-PTA handset.');
      if (fields.oneTimeCharges > 0) {
        notes.push(`${product.one_time_charges_label || 'One-time charges'} of ${formatPkr(fields.oneTimeCharges)} are due at signing.`);
      }
      if (plan.islamic_mode) notes.push('Islamic plan: the sale price is fixed at signing.');
      const specs = product.category === 'solar' ? parseSolarAttributes(product.attributes) : null;
      const summary = productSpecs(product);
      notes.push(...summary.notes.filter((note) => !note.startsWith('Suits: ')));
      if (specs) {
        const site = solarSiteNotes(specs, { meterPhase: 'unknown', occupancy: 'unknown' });
        notes.push(...site.blockers, ...site.notes);
        if (plan.financed_by === 'partner_bank') notes.push('Bank financing requires property ownership.');
      }
      if (plan.financed_by === 'partner_bank') notes.push(PARTNER_BANK_NOTICE);
      notes.push('Final terms are confirmed by the shop after verification; this is not an approval.');

      records.push({
        product: product.name,
        brand: product.brand,
        category: product.category,
        cashPrice: formatPkr(fields.cashPrice),
        ptaStatus: product.pta_status,
        oneTimeCharges: fields.oneTimeCharges > 0 ? formatPkr(fields.oneTimeCharges) : null,
        solar: specs ? describeSolar(specs) : null,
        details: summary.description,
        plan: plan.name,
        financedBy: plan.financed_by,
        pricing: describePlan(plan),
        islamic: plan.islamic_mode,
        minimumAdvance: formatPkr(advance),
        verification: {
          guarantors: plan.guarantors_required,
          documents: plan.documents_required,
          postDatedCheques: postDatedChequesRequired(plan, fields.cashPrice),
        },
        tenures,
        notes,
      });
    }
  }
  return records;
}
