/**
 * Catalogue import (CSV) and AI-agent export (JSON).
 *
 * Import: a shop loads products and installment price lists it is licensed to
 * use (its own price sheet, or a dataset whose licence allows it). Columns:
 *
 *   name, brand, category, cash_price, pta_status, one_time_charges,
 *   one_time_charges_label, price_3, price_6, price_9, price_12, ...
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
  planOptions,
  planProductIssues,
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
      prices,
    });
  });
  return { products, errors };
}

export const CATALOG_CSV_TEMPLATE = [
  'name,brand,category,cash_price,pta_status,one_time_charges,one_time_charges_label,price_3,price_6,price_9,price_12',
  'Redmi 15C,Xiaomi,mobile,32000,approved,0,,38000,45000,48000,52000',
  'Honda CD 70,Honda,motorcycle,165000,not_applicable,3500,Registration and number plate,,,,',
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
  plan: string;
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
      notes.push('Final terms are confirmed by the shop after verification; this is not an approval.');

      records.push({
        product: product.name,
        brand: product.brand,
        category: product.category,
        cashPrice: formatPkr(fields.cashPrice),
        ptaStatus: product.pta_status,
        oneTimeCharges: fields.oneTimeCharges > 0 ? formatPkr(fields.oneTimeCharges) : null,
        plan: plan.name,
        pricing: describePlan(plan),
        islamic: plan.islamic_mode,
        minimumAdvance: formatPkr(advance),
        verification: {
          guarantors: plan.guarantors_required,
          documents: plan.documents_required,
          postDatedCheques: plan.post_dated_cheques_required,
        },
        tenures,
        notes,
      });
    }
  }
  return records;
}
