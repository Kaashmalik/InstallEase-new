/**
 * Shop financing plans and deals → quote engine inputs.
 *
 * A plan is the shop's standing offer (pricing method, tenures, minimum
 * advance, fees, charge cap, rounding, guarantor/document requirements).
 * A deal is what the customer picks: product, advance, tenure, first due date.
 * Plans own the limits, so the browser cannot loosen them.
 *
 * Money in plans/products is PKR as stored in the database (DECIMAL 12,2);
 * it is converted to paisa exactly here.
 */

import {
  advanceFromPercent,
  createQuote,
  formatPercent,
  formatPkr,
  FINANCING_METHODS,
  minimumAdvance,
  mulDivRound,
  quoteOptions,
  type FinancingMethod,
  type Frequency,
  type Paisa,
  type QuoteInput,
  type QuoteLimits,
  type QuoteOption,
  type QuoteResult,
} from './installments';
import { dbMoneyToPaisa } from './balances';

export const PRODUCT_CATEGORIES = ['mobile', 'motorcycle', 'solar', 'appliance', 'electronics', 'furniture', 'other'] as const;

/** Who finances a plan: the shop itself, or a partner bank (quote/referral only). */
export const FINANCIERS = ['shop', 'partner_bank'] as const;
export type Financier = (typeof FINANCIERS)[number];
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export interface FinancingPlan {
  plan_id: string;
  name: string;
  /** Null: the plan applies to every category. */
  category: ProductCategory | null;
  pricing_method: FinancingMethod;
  /** Percent methods: basis points (150 = 1.5%). */
  rate_basis_points: number | null;
  /** fixed_markup: charge in PKR. */
  fixed_charge: number | string | null;
  /** Tenures offered: months, or number of payments for harvest plans. */
  allowed_months: number[];
  /**
   * Months between payments: 1 (monthly) or 6 (harvest, Rabi/Kharif).
   * Missing on rows read before the harvest migration; treated as monthly.
   */
  payment_interval_months?: number;
  min_advance_basis_points: number;
  min_advance_amount: number | string;
  upfront_fee_amount: number | string;
  upfront_fee_basis_points: number;
  max_charge_basis_points: number;
  rounding_unit_paisa: number;
  guarantors_required: number;
  documents_required: string[];
  /** Post-dated cheques the customer must hand over as security; 0 = none. */
  post_dated_cheques_required: number;
  /**
   * High-value rule: when the cash price is above this amount (PKR), at least
   * `high_value_cheques` post-dated cheques are required. Null: no rule.
   */
  high_value_amount: number | string | null;
  high_value_cheques: number;
  /** Mobiles: only PTA-approved handsets may be financed on this plan. */
  requires_pta_approved: boolean;
  /**
   * Islamic (Musawamah-style) plan: the sale price is fixed at signing and the
   * plan may not use interest-style reducing-balance pricing.
   */
  islamic_mode: boolean;
  /**
   * 'partner_bank': the bank decides and lends, so the shop can quote the plan
   * but not create its own installment contract on it.
   */
  financed_by: Financier;
  version: number;
  is_active: boolean;
}

export const PTA_STATUSES = ['approved', 'non_pta', 'not_applicable'] as const;
export type PtaStatus = (typeof PTA_STATUSES)[number];

export interface Product {
  product_id: string;
  name: string;
  brand: string | null;
  category: ProductCategory;
  cash_price: number | string;
  /** Mobiles: Pakistan Telecommunication Authority registration status. */
  pta_status: PtaStatus;
  /** One-time charges due at signing, never financed (e.g. bike registration, number plate). */
  one_time_charges: number | string;
  one_time_charges_label: string | null;
  /** Category-specific specs, e.g. solar `SolarAttributes`; `{}` when none. */
  attributes: Record<string, unknown>;
  is_active: boolean;
}

/** Shop price list: installment price of a product for a given tenure. */
export interface ProductInstallmentPrice {
  product_id: string;
  months: number;
  installment_price: number | string;
}

export type AdvanceInput =
  | { mode: 'amount'; amount: Paisa }
  | { mode: 'percent'; basisPoints: number };

export interface Deal {
  cashPrice: Paisa;
  advance: AdvanceInput;
  months: number;
  firstDueDate: string;
  /** installment_price plans: total price on installments for `months`. */
  installmentPrice?: Paisa;
  /** Product one-time charges (registration etc.), added to the amount due at signing. */
  oneTimeCharges?: Paisa;
}

export const PRICING_METHOD_LABELS: Record<FinancingMethod, string> = {
  zero_charge: 'Zero charge (cash price only)',
  fixed_markup: 'Fixed markup amount',
  installment_price: 'Installment price list',
  percent_of_cash_price: '% of cash price',
  percent_of_balance: '% of remaining balance',
  flat_monthly_percent: 'Flat % per month on balance',
  reducing_balance_monthly: '% per month on reducing balance (bank-style)',
};

export const PTA_LABELS: Record<PtaStatus, string> = {
  approved: 'PTA approved',
  non_pta: 'Non-PTA',
  not_applicable: 'Not applicable',
};

export const isFinancingMethod = (value: unknown): value is FinancingMethod =>
  (FINANCING_METHODS as readonly unknown[]).includes(value);

/** Harvest plans: one payment every 6 months, after the Rabi and Kharif crops. */
export const HARVEST_INTERVAL_MONTHS = 6;
export const isHarvestPlan = (plan: Pick<FinancingPlan, 'payment_interval_months'>) =>
  plan.payment_interval_months === HARVEST_INTERVAL_MONTHS;
export const planFrequency = (plan: Pick<FinancingPlan, 'payment_interval_months'>): Frequency =>
  isHarvestPlan(plan) ? 'every_6_months' : 'monthly';
/** Pricing methods a harvest plan may use (no bank-style reducing balance, no per-month price list). */
export const HARVEST_METHODS: readonly FinancingMethod[] =
  ['zero_charge', 'fixed_markup', 'percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent'];

/** "12 months" or "4 harvest payments (24 months)". */
export function tenureLabel(plan: Pick<FinancingPlan, 'payment_interval_months'>, count: number): string {
  if (!isHarvestPlan(plan)) return `${count} month${count === 1 ? '' : 's'}`;
  return `${count} harvest payment${count === 1 ? '' : 's'} (${count * HARVEST_INTERVAL_MONTHS} months)`;
}

export function planLimits(plan: FinancingPlan): QuoteLimits {
  return {
    minInstallments: 1,
    maxInstallments: 60,
    maxChargeBasisPoints: plan.max_charge_basis_points,
    allowedCounts: plan.allowed_months,
    minDownPaymentBasisPoints: plan.min_advance_basis_points,
    minDownPayment: dbMoneyToPaisa(plan.min_advance_amount),
  };
}

export function advanceAmount(cashPrice: Paisa, advance: AdvanceInput, roundingUnit: Paisa = 1): Paisa {
  return advance.mode === 'amount'
    ? advance.amount
    : advanceFromPercent(cashPrice, advance.basisPoints, roundingUnit);
}

/** Fixed fee plus percentage-of-cash-price fee, both due at signing. */
export function upfrontFee(plan: FinancingPlan, cashPrice: Paisa): Paisa {
  return dbMoneyToPaisa(plan.upfront_fee_amount) + mulDivRound(cashPrice, plan.upfront_fee_basis_points, 10_000);
}

export function planQuoteInput(plan: FinancingPlan, deal: Deal): QuoteInput {
  return {
    cashPrice: deal.cashPrice,
    downPayment: advanceAmount(deal.cashPrice, deal.advance, plan.rounding_unit_paisa),
    method: plan.pricing_method,
    fixedCharge: plan.pricing_method === 'fixed_markup' ? dbMoneyToPaisa(plan.fixed_charge) : undefined,
    installmentPrice: plan.pricing_method === 'installment_price' ? deal.installmentPrice : undefined,
    rateBasisPoints: plan.rate_basis_points ?? undefined,
    upfrontFee: upfrontFee(plan, deal.cashPrice) + (deal.oneTimeCharges ?? 0),
    roundingUnit: plan.rounding_unit_paisa,
    installmentCount: deal.months,
    frequency: planFrequency(plan),
    firstDueDate: deal.firstDueDate,
  };
}

export function quotePlanDeal(plan: FinancingPlan, deal: Deal): QuoteResult {
  return createQuote(planQuoteInput(plan, deal), planLimits(plan));
}

/**
 * Plan rules that depend on the product rather than on the numbers. The
 * database enforces the same rules when the application is created.
 */
export function planProductIssues(plan: FinancingPlan, product: Product): string[] {
  const issues: string[] = [];
  if (plan.category !== null && plan.category !== product.category) {
    issues.push('This plan does not cover this product category.');
  }
  if (plan.requires_pta_approved && product.category === 'mobile' && product.pta_status !== 'approved') {
    issues.push('This plan only finances PTA-approved phones.');
  }
  return issues;
}

/**
 * Smallest advance a plan accepts for a cash price, rounded up to the plan's
 * rounding unit so it still meets the minimum.
 */
export function minimumAdvanceFor(plan: FinancingPlan, cashPrice: Paisa): Paisa {
  const minimum = minimumAdvance(cashPrice, planLimits(plan));
  const unit = plan.rounding_unit_paisa;
  return Math.min(cashPrice - 1, Math.ceil(minimum / unit) * unit);
}

/** Post-dated cheques a deal needs: the plan's base count, raised for high-value items. */
export function postDatedChequesRequired(plan: FinancingPlan, cashPrice: Paisa): number {
  const threshold = plan.high_value_amount === null || plan.high_value_amount === undefined
    ? null : dbMoneyToPaisa(plan.high_value_amount);
  const highValue = threshold !== null && cashPrice > threshold ? plan.high_value_cheques ?? 0 : 0;
  return Math.max(plan.post_dated_cheques_required, highValue);
}

/** Partner-bank plans are quotes/referrals; the shop does not book them as contracts. */
export const canCreateApplication = (plan: FinancingPlan) => plan.financed_by === 'shop';

export const PARTNER_BANK_NOTICE =
  'Partner bank plan: this is an estimate. The bank approves and lends; refer the customer to the bank.';

/** Deal values that come from the product itself. */
export const productDealFields = (product: Product) => ({
  cashPrice: dbMoneyToPaisa(product.cash_price),
  oneTimeCharges: dbMoneyToPaisa(product.one_time_charges),
});

/** Installment price for a tenure from the product price list, in paisa. */
export function priceListLookup(
  prices: readonly ProductInstallmentPrice[],
  productId: string | null | undefined,
  months: number,
): Paisa | undefined {
  const row = prices.find((price) => price.product_id === productId && price.months === months);
  return row ? dbMoneyToPaisa(row.installment_price) : undefined;
}

/**
 * Every tenure the plan offers for this deal. For price-list plans, each
 * tenure uses its own listed installment price.
 */
export function planOptions(
  plan: FinancingPlan,
  deal: Omit<Deal, 'months' | 'installmentPrice'>,
  priceFor: (months: number) => Paisa | undefined = () => undefined,
): QuoteOption[] {
  const limits = planLimits(plan);
  if (plan.pricing_method !== 'installment_price') {
    return quoteOptions(planQuoteInput(plan, { ...deal, months: 1 }), limits);
  }
  return [...plan.allowed_months].sort((a, b) => a - b).map((months) => ({
    installmentCount: months,
    result: quotePlanDeal(plan, { ...deal, months, installmentPrice: priceFor(months) }),
  }));
}

/** Plans usable for a product category (category-specific plans plus general ones). */
export const plansForCategory = (plans: readonly FinancingPlan[], category: ProductCategory | null | undefined) =>
  plans.filter((plan) => plan.is_active && (plan.category === null || plan.category === category));

/** One-line description of how a plan prices the deal. */
export function describePlan(plan: FinancingPlan): string {
  const pricing = describePricing(plan);
  return isHarvestPlan(plan) ? `${pricing}; paid every 6 months after harvest` : pricing;
}

function describePricing(plan: FinancingPlan): string {
  const rate = plan.rate_basis_points ? formatPercent(plan.rate_basis_points) : '';
  switch (plan.pricing_method) {
    case 'zero_charge': return 'No markup';
    case 'fixed_markup': return `Fixed markup ${formatPkr(dbMoneyToPaisa(plan.fixed_charge))}`;
    case 'installment_price': return 'Shop price list per tenure';
    case 'percent_of_cash_price': return `${rate} of cash price`;
    case 'percent_of_balance': return `${rate} of remaining balance`;
    case 'flat_monthly_percent': return `${rate} flat per month on remaining balance`;
    case 'reducing_balance_monthly':
      return `${rate} per month (${formatPercent((plan.rate_basis_points ?? 0) * 12)} a year, nominal) on reducing balance`;
  }
}
