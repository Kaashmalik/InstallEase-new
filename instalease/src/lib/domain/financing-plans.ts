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
  mulDivRound,
  quoteOptions,
  type FinancingMethod,
  type Paisa,
  type QuoteInput,
  type QuoteLimits,
  type QuoteOption,
  type QuoteResult,
} from './installments';
import { dbMoneyToPaisa } from './balances';

export const PRODUCT_CATEGORIES = ['mobile', 'motorcycle', 'appliance', 'electronics', 'furniture', 'other'] as const;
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
  allowed_months: number[];
  min_advance_basis_points: number;
  min_advance_amount: number | string;
  upfront_fee_amount: number | string;
  upfront_fee_basis_points: number;
  max_charge_basis_points: number;
  rounding_unit_paisa: number;
  guarantors_required: number;
  documents_required: string[];
  version: number;
  is_active: boolean;
}

export interface Product {
  product_id: string;
  name: string;
  brand: string | null;
  category: ProductCategory;
  cash_price: number | string;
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
}

export const PRICING_METHOD_LABELS: Record<FinancingMethod, string> = {
  zero_charge: 'Zero charge (cash price only)',
  fixed_markup: 'Fixed markup amount',
  installment_price: 'Installment price list',
  percent_of_cash_price: '% of cash price',
  percent_of_balance: '% of remaining balance',
  flat_monthly_percent: 'Flat % per month on balance',
};

export const isFinancingMethod = (value: unknown): value is FinancingMethod =>
  (FINANCING_METHODS as readonly unknown[]).includes(value);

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
    upfrontFee: upfrontFee(plan, deal.cashPrice),
    roundingUnit: plan.rounding_unit_paisa,
    installmentCount: deal.months,
    frequency: 'monthly',
    firstDueDate: deal.firstDueDate,
  };
}

export function quotePlanDeal(plan: FinancingPlan, deal: Deal): QuoteResult {
  return createQuote(planQuoteInput(plan, deal), planLimits(plan));
}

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
  const rate = plan.rate_basis_points ? formatPercent(plan.rate_basis_points) : '';
  switch (plan.pricing_method) {
    case 'zero_charge': return 'No markup';
    case 'fixed_markup': return `Fixed markup ${formatPkr(dbMoneyToPaisa(plan.fixed_charge))}`;
    case 'installment_price': return 'Shop price list per tenure';
    case 'percent_of_cash_price': return `${rate} of cash price`;
    case 'percent_of_balance': return `${rate} of remaining balance`;
    case 'flat_monthly_percent': return `${rate} flat per month on remaining balance`;
  }
}
