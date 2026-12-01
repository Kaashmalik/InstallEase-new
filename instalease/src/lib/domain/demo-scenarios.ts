/**
 * Demo catalogue for "Ayan Mobile" (synthetic; prices are illustrative, not
 * market quotes). Mirrors `supabase/seed/demo_ayan_mobile.sql` and backs the
 * golden scenario tests, so the seed data and the engine stay in agreement.
 */

import type { FinancingPlan, Product, ProductInstallmentPrice } from './financing-plans';

export const DEMO_SHOP_ID = 'a7a00000-0000-4000-8000-000000000001';

const plan = (overrides: Partial<FinancingPlan> & Pick<FinancingPlan, 'plan_id' | 'name' | 'pricing_method'>): FinancingPlan => ({
  category: null,
  rate_basis_points: null,
  fixed_charge: null,
  allowed_months: [3, 6, 9, 12],
  min_advance_basis_points: 0,
  min_advance_amount: 0,
  upfront_fee_amount: 0,
  upfront_fee_basis_points: 0,
  max_charge_basis_points: 5000,
  rounding_unit_paisa: 100,
  guarantors_required: 1,
  documents_required: ['Customer CNIC copy', 'Guarantor CNIC copy'],
  version: 1,
  is_active: true,
  ...overrides,
});

export const DEMO_PLANS = {
  /** Mobiles: shop price list per tenure (e.g. Redmi 15C cash 32,000 → 45,000 over 6 months). */
  mobilePriceList: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a1',
    name: 'Mobile easy installments (price list)',
    category: 'mobile',
    pricing_method: 'installment_price',
    allowed_months: [3, 6, 9, 12],
    min_advance_basis_points: 2500,
    max_charge_basis_points: 10000,
    rounding_unit_paisa: 100,
    guarantors_required: 1,
    documents_required: ['Customer CNIC copy', 'Guarantor CNIC copy', 'Customer photo'],
  }),
  /** Mobiles: 0% for 3 months with a larger advance. */
  mobileZeroCharge: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a2',
    name: 'Mobile 0% (3 months)',
    category: 'mobile',
    pricing_method: 'zero_charge',
    allowed_months: [3],
    min_advance_basis_points: 3000,
    rounding_unit_paisa: 100,
  }),
  /** Motorcycles: flat 1.5% per month on the balance, 6–60 months, Rs 2,000 file charges. */
  motorcycleFlat: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a3',
    name: 'Bike installments (1.5% flat per month)',
    category: 'motorcycle',
    pricing_method: 'flat_monthly_percent',
    rate_basis_points: 150,
    allowed_months: [6, 12, 18, 24, 36, 48, 60],
    min_advance_basis_points: 2000,
    upfront_fee_amount: 2000,
    max_charge_basis_points: 10000,
    rounding_unit_paisa: 1000,
    guarantors_required: 2,
    documents_required: ['Customer CNIC copy', 'Guarantor CNIC copies (2)', 'Utility bill', 'Income proof'],
  }),
  /** Appliances: 20% of cash price, any offered tenure. */
  appliancePercent: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a4',
    name: 'Appliances (20% of cash price)',
    category: 'appliance',
    pricing_method: 'percent_of_cash_price',
    rate_basis_points: 2000,
    allowed_months: [3, 6, 12],
    min_advance_basis_points: 2000,
    rounding_unit_paisa: 100,
  }),
} satisfies Record<string, FinancingPlan>;

export const DEMO_PRODUCTS = {
  redmi15c: {
    product_id: 'a7a00000-0000-4000-8000-0000000000b1',
    name: 'Redmi 15C (illustrative)', brand: 'Xiaomi', category: 'mobile', cash_price: 32000, is_active: true,
  },
  hondaCd70: {
    product_id: 'a7a00000-0000-4000-8000-0000000000b2',
    name: 'Honda CD 70 (illustrative)', brand: 'Honda', category: 'motorcycle', cash_price: 165000, is_active: true,
  },
  fridge: {
    product_id: 'a7a00000-0000-4000-8000-0000000000b3',
    name: 'Refrigerator 14 cu ft (illustrative)', brand: 'Generic', category: 'appliance', cash_price: 120000, is_active: true,
  },
} satisfies Record<string, Product>;

/** Shop price list for the Redmi 15C on installments. */
export const DEMO_PRICE_LIST: ProductInstallmentPrice[] = [
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 3, installment_price: 38000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 6, installment_price: 45000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 9, installment_price: 48000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 12, installment_price: 52000 },
];
