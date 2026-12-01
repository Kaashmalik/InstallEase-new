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
  post_dated_cheques_required: 0,
  requires_pta_approved: false,
  islamic_mode: false,
  financed_by: 'shop',
  version: 1,
  is_active: true,
  ...overrides,
});

const product = (overrides: Omit<Product,
  'pta_status' | 'one_time_charges' | 'one_time_charges_label' | 'attributes' | 'is_active'> & Partial<Product>): Product => ({
  pta_status: 'not_applicable',
  one_time_charges: 0,
  one_time_charges_label: null,
  attributes: {},
  is_active: true,
  ...overrides,
});

const solarDocuments = [
  'Customer CNIC copy', 'Guarantor CNIC copy', 'Paid electricity bill', 'Roof ownership proof or landlord NOC',
];

export const DEMO_PLANS = {
  /** Mobiles: shop price list per tenure (e.g. Redmi 15C cash 32,000 → 45,000 over 6 months). PTA-approved only. */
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
    requires_pta_approved: true,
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
  /** Motorcycles: flat 1.5% per month on the balance, 6–60 months, Rs 2,000 file charges, 1 security cheque. */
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
    post_dated_cheques_required: 1,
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
  /** Bank-style: 2% per month on the reducing balance, 15% minimum advance, security cheques. */
  bankReducing: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a5',
    name: 'Bank-style (2% per month reducing)',
    category: null,
    pricing_method: 'reducing_balance_monthly',
    rate_basis_points: 200,
    allowed_months: [6, 12, 18, 24],
    min_advance_basis_points: 1500,
    max_charge_basis_points: 5000,
    rounding_unit_paisa: 100,
    guarantors_required: 1,
    documents_required: ['Customer CNIC copy', 'Guarantor CNIC copy', 'Salary slip or bank statement'],
    post_dated_cheques_required: 6,
  }),
  /** Islamic (Musawamah-style): fixed sale price agreed at signing, no interest-style pricing. */
  islamicFixed: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a6',
    name: 'Islamic fixed price (Musawamah)',
    category: null,
    pricing_method: 'percent_of_cash_price',
    rate_basis_points: 2500,
    allowed_months: [6, 12],
    min_advance_basis_points: 2000,
    max_charge_basis_points: 5000,
    rounding_unit_paisa: 100,
    islamic_mode: true,
  }),
  /** Solar, shop-financed: price list per tenure, ~33% advance (sample figures from the product brief). */
  solarVendor: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a7',
    name: 'Solar easy installments (price list)',
    category: 'solar',
    pricing_method: 'installment_price',
    allowed_months: [12, 18, 24],
    min_advance_basis_points: 3000,
    max_charge_basis_points: 5000,
    rounding_unit_paisa: 100,
    guarantors_required: 1,
    documents_required: solarDocuments,
  }),
  /** Solar via a partner bank: 1.3% per month reducing, 3–5 years, 25% down. Quote/referral only. */
  solarPartnerBank: plan({
    plan_id: 'a7a00000-0000-4000-8000-0000000000a8',
    name: 'Solar bank financing (partner bank)',
    category: 'solar',
    pricing_method: 'reducing_balance_monthly',
    rate_basis_points: 130,
    allowed_months: [36, 60],
    min_advance_basis_points: 2500,
    max_charge_basis_points: 10000,
    rounding_unit_paisa: 100,
    guarantors_required: 0,
    documents_required: ['Customer CNIC copy', 'Last 6 electricity bills', 'Bank statement or salary slip', 'Property ownership proof'],
    financed_by: 'partner_bank',
  }),
} satisfies Record<string, FinancingPlan>;

export const DEMO_PRODUCTS = {
  redmi15c: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b1',
    name: 'Redmi 15C (illustrative)', brand: 'Xiaomi', category: 'mobile', cash_price: 32000,
    pta_status: 'approved',
  }),
  hondaCd70: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b2',
    name: 'Honda CD 70 (illustrative)', brand: 'Honda', category: 'motorcycle', cash_price: 165000,
    one_time_charges: 3500, one_time_charges_label: 'Registration and number plate',
  }),
  fridge: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b3',
    name: 'Refrigerator 14 cu ft (illustrative)', brand: 'Generic', category: 'appliance', cash_price: 120000,
  }),
  nonPtaPhone: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b4',
    name: 'Imported phone, non-PTA (illustrative)', brand: 'Generic', category: 'mobile', cash_price: 60000,
    pta_status: 'non_pta',
  }),
  electricScooter: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b5',
    name: 'Electric scooter (illustrative)', brand: 'Generic EV', category: 'motorcycle', cash_price: 280000,
    one_time_charges: 3500, one_time_charges_label: 'Registration and number plate',
  }),
  solar3kw: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b6',
    name: '3 kW hybrid solar with lithium battery (illustrative)', brand: 'Generic', category: 'solar', cash_price: 540000,
    attributes: {
      system_size_kw: 3, system_type: 'hybrid', net_metering_included: false, battery_included: true,
      ideal_load: '1 inverter AC, 1 fridge, 5 fans, 10 LED lights',
    },
  }),
  solar5kw: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b7',
    name: '5 kW hybrid + net metering (illustrative)', brand: 'Generic', category: 'solar', cash_price: 820000,
    attributes: {
      system_size_kw: 5, system_type: 'hybrid', net_metering_included: true, battery_included: true,
      ideal_load: '2 inverter ACs, fridge, washing machine, water pump, fans and lights',
    },
  }),
  solar10kw: product({
    product_id: 'a7a00000-0000-4000-8000-0000000000b8',
    name: '10 kW on-grid net metering (illustrative)', brand: 'Generic', category: 'solar', cash_price: 1350000,
    attributes: {
      system_size_kw: 10, system_type: 'on_grid', net_metering_included: true, battery_included: false,
      roof_area_sqft: 700, ideal_load: '4 inverter ACs and full house load',
    },
  }),
} satisfies Record<string, Product>;

/** Shop price list for the Redmi 15C on installments. */
export const DEMO_PRICE_LIST: ProductInstallmentPrice[] = [
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 3, installment_price: 38000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 6, installment_price: 45000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 9, installment_price: 48000 },
  { product_id: DEMO_PRODUCTS.redmi15c.product_id, months: 12, installment_price: 52000 },
  // Solar price lists (sample figures from the product brief; 3 kW has no 24-month price).
  { product_id: DEMO_PRODUCTS.solar3kw.product_id, months: 12, installment_price: 604800 },
  { product_id: DEMO_PRODUCTS.solar3kw.product_id, months: 18, installment_price: 633600 },
  { product_id: DEMO_PRODUCTS.solar5kw.product_id, months: 12, installment_price: 917200 },
  { product_id: DEMO_PRODUCTS.solar5kw.product_id, months: 24, installment_price: 995200 },
  { product_id: DEMO_PRODUCTS.solar10kw.product_id, months: 12, installment_price: 1512000 },
  { product_id: DEMO_PRODUCTS.solar10kw.product_id, months: 24, installment_price: 1638000 },
];
