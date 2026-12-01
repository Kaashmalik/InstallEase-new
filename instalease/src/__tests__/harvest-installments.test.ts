import { describe, expect, it } from '@jest/globals';
import { createQuote, scheduleDates } from '@/lib/domain/installments';
import {
  describePlan, isHarvestPlan, productDealFields, quotePlanDeal, tenureLabel, type Product,
} from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import { planDraftToRow } from '@/app/shop/settings/financing/page';

const harvest = DEMO_PLANS.tubewellHarvest;
const pump = DEMO_PRODUCTS.tubewell10hpSubmersible as Product;

describe('harvest installments (one qist every 6 months)', () => {
  it('schedules payments 6 months apart, keeping month-end anchoring', () => {
    expect(scheduleDates('2027-05-15', 4, 'every_6_months')).toEqual(['2027-05-15', '2027-11-15', '2028-05-15', '2028-11-15']);
    expect(scheduleDates('2027-08-31', 2, 'every_6_months')).toEqual(['2027-08-31', '2028-02-29']);
  });

  it('charges the monthly rate for every month of the term (10 HP tubewell, 30%, 4 payments)', () => {
    const result = quotePlanDeal(harvest, {
      ...productDealFields(pump), advance: { mode: 'percent', basisPoints: 3000 }, months: 4, firstDueDate: '2027-05-15',
    });
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.quote.input.downPayment).toBe(43_500_000);
    expect(result.quote.charge).toBe(48_720_000); // 1,015,000 × 2% × 24 months
    expect(result.quote.regularInstallment).toBe(37_555_000);
    expect(result.quote.finalInstallment).toBe(37_555_000);
    expect(result.quote.schedule.map((row) => row.dueDate)).toEqual(['2027-05-15', '2027-11-15', '2028-05-15', '2028-11-15']);
  });

  it('keeps bank-style reducing balance monthly only', () => {
    const result = createQuote({
      cashPrice: 100_000_00, downPayment: 30_000_00, method: 'reducing_balance_monthly', rateBasisPoints: 200,
      installmentCount: 4, frequency: 'every_6_months', firstDueDate: '2027-05-15',
    });
    expect(result.ok ? [] : result.errors.map((e) => e.code)).toContain('INVALID_FREQUENCY');
  });

  it('labels tenures and plans for farmers', () => {
    expect(isHarvestPlan(harvest)).toBe(true);
    expect(isHarvestPlan(DEMO_PLANS.solarTubewell)).toBe(false);
    expect(tenureLabel(harvest, 4)).toBe('4 harvest payments (24 months)');
    expect(tenureLabel(DEMO_PLANS.solarTubewell, 12)).toBe('12 months');
    expect(describePlan(harvest)).toBe('2% flat per month on remaining balance; paid every 6 months after harvest');
  });
});

describe('plan settings', () => {
  const draft = {
    name: 'Harvest 2%', category: 'solar' as const, method: 'flat_monthly_percent' as const, rate: '2', fixedCharge: '',
    tenures: [4, 2], minAdvancePercent: '30', minAdvanceAmount: '0', feeAmount: '0', feePercent: '0',
    maxChargePercent: '50', rounding: 1000, guarantors: 1, documents: 'Customer CNIC copy', cheques: '2',
    highValueAmount: '', highValueCheques: '0', ptaOnly: false, islamic: false, financier: 'shop' as const, harvest: true,
  };

  it('saves a harvest plan with a 6-month interval', () => {
    expect(planDraftToRow(draft)).toMatchObject({ allowed_months: [2, 4], payment_interval_months: 6, high_value_cheques: 0 });
    expect(planDraftToRow({ ...draft, harvest: false })).toMatchObject({ payment_interval_months: 1 });
  });

  it('refuses reducing-balance or price-list pricing on a harvest plan', () => {
    expect(planDraftToRow({ ...draft, method: 'reducing_balance_monthly' })).toMatch(/monthly only/);
    expect(planDraftToRow({ ...draft, method: 'installment_price' })).toMatch(/monthly only/);
  });

  it('validates the high-value cheque count', () => {
    expect(planDraftToRow({ ...draft, highValueAmount: '100000', highValueCheques: '2' })).toMatchObject({ high_value_cheques: 2 });
    expect(planDraftToRow({ ...draft, highValueCheques: 'x' })).toBe('High-value cheques must be 0–60.');
  });
});
