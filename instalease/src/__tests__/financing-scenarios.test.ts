/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { createQuote, parsePercent, splitWithRounding, type Quote, type QuoteResult } from '@/lib/domain/installments';
import {
  planOptions,
  planProductIssues,
  priceListLookup,
  productDealFields,
  quotePlanDeal,
  type Deal,
} from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';

const pkr = (rupees: number) => Math.round(rupees * 100);
const ok = (result: QuoteResult): Quote => {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.quote;
};
const amounts = (quote: Quote) => quote.schedule.map((row) => row.amount / 100);
const codes = (result: QuoteResult) => (result.ok ? [] : result.errors.map((error) => error.code));

const redmi = DEMO_PRODUCTS.redmi15c.product_id;
const priceFor = (months: number) => priceListLookup(DEMO_PRICE_LIST, redmi, months);

describe('Ali buys a Redmi 15C at Ayan Mobile (cash 32,000; 45,000 on 6 months; 10,000 advance)', () => {
  const deal: Deal = {
    cashPrice: pkr(32_000),
    advance: { mode: 'amount', amount: pkr(10_000) },
    months: 6,
    firstDueDate: '2027-01-10',
    installmentPrice: priceFor(6),
  };

  it('finances 35,000 over 6 months: 5,833 × 5 + 5,835 at Rs 1 rounding', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.mobilePriceList, deal));
    expect(quote.principal).toBe(pkr(22_000));
    expect(quote.charge).toBe(pkr(13_000));
    expect(quote.financedTotal).toBe(pkr(35_000));
    expect(quote.installmentPrice).toBe(pkr(45_000));
    expect(quote.dueAtSigning).toBe(pkr(10_000));
    expect(amounts(quote)).toEqual([5833, 5833, 5833, 5833, 5833, 5835]);
    expect(quote.chargeBasisPointsOfCashPrice).toBe(4063); // 40.63% of the cash price
    expect(quote.schedule.map((row) => row.dueDate)).toEqual(
      ['2027-01-10', '2027-02-10', '2027-03-10', '2027-04-10', '2027-05-10', '2027-06-10']);
  });

  it('at exact paisa the split is 5,833.33 × 5 + 5,833.35 (no residual)', () => {
    const quote = ok(createQuote({
      cashPrice: pkr(32_000), downPayment: pkr(10_000), method: 'installment_price',
      installmentPrice: pkr(45_000), installmentCount: 6, frequency: 'monthly', firstDueDate: '2027-01-10',
    }, { minInstallments: 1, maxInstallments: 60, maxChargeBasisPoints: 10_000 }));
    expect(amounts(quote)).toEqual([5833.33, 5833.33, 5833.33, 5833.33, 5833.33, 5833.35]);
  });

  it('shows every tenure from the price list', () => {
    const options = planOptions(DEMO_PLANS.mobilePriceList, { ...deal }, priceFor);
    expect(options.map(({ installmentCount, result }) => [installmentCount, ok(result).regularInstallment / 100]))
      .toEqual([[3, 9333], [6, 5833], [9, 4222], [12, 3500]]);
  });

  it('requires at least 25% advance (8,000)', () => {
    const result = quotePlanDeal(DEMO_PLANS.mobilePriceList, { ...deal, advance: { mode: 'amount', amount: pkr(7_000) } });
    expect(codes(result)).toContain('DOWN_PAYMENT_BELOW_MINIMUM');
  });

  it('rejects tenures the shop does not offer and prices below cash', () => {
    expect(codes(quotePlanDeal(DEMO_PLANS.mobilePriceList, { ...deal, months: 5 }))).toContain('COUNT_NOT_OFFERED');
    expect(codes(quotePlanDeal(DEMO_PLANS.mobilePriceList, { ...deal, installmentPrice: pkr(30_000) })))
      .toContain('INSTALLMENT_PRICE_BELOW_CASH');
  });

  it('the 0% plan splits 22,000 over 3 months', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.mobileZeroCharge, { ...deal, months: 3 }));
    expect(amounts(quote)).toEqual([7333, 7333, 7334]);
    expect(quote.charge).toBe(0);
  });
});

describe('Honda CD 70 (cash 165,000; 1.5% flat per month; Rs 10 rounding; Rs 2,000 file charges)', () => {
  const bike = DEMO_PLANS.motorcycleFlat;
  const base = { cashPrice: pkr(165_000), firstDueDate: '2027-02-01' };

  it('50,000 advance, 12 months', () => {
    const quote = ok(quotePlanDeal(bike, { ...base, advance: { mode: 'amount', amount: pkr(50_000) }, months: 12 }));
    expect(quote.charge).toBe(pkr(20_700)); // 115,000 × 1.5% × 12
    expect(quote.regularInstallment).toBe(pkr(11_310));
    expect(quote.finalInstallment).toBe(pkr(11_290));
    expect(quote.installmentPrice).toBe(pkr(185_700));
    expect(quote.dueAtSigning).toBe(pkr(52_000));
    expect(quote.totalPayable).toBe(pkr(187_700));
  });

  it('30% advance (49,500), 12 months', () => {
    const quote = ok(quotePlanDeal(bike, { ...base, advance: { mode: 'percent', basisPoints: 3000 }, months: 12 }));
    expect(quote.input.downPayment).toBe(pkr(49_500));
    expect(quote.charge).toBe(pkr(20_790));
    expect([quote.regularInstallment, quote.finalInstallment]).toEqual([pkr(11_360), pkr(11_330)]);
  });

  it('compares every tenure up to 60 months for the same advance', () => {
    const options = planOptions(bike, { ...base, advance: { mode: 'amount', amount: pkr(50_000) } });
    const table = options.map(({ installmentCount, result }) => {
      const quote = ok(result);
      return [installmentCount, quote.regularInstallment / 100, quote.finalInstallment / 100, quote.installmentPrice / 100];
    });
    expect(table).toEqual([
      [6, 20_890, 20_900, 175_350],
      [12, 11_310, 11_290, 185_700],
      [18, 8_110, 8_180, 196_050],
      [24, 6_520, 6_440, 206_400],
      [36, 4_920, 4_900, 227_100],
      [48, 4_120, 4_160, 247_800],
      [60, 3_640, 3_740, 268_500],
    ]);
  });

  it('requires a 20% advance (33,000)', () => {
    const result = quotePlanDeal(bike, { ...base, advance: { mode: 'amount', amount: pkr(30_000) }, months: 12 });
    expect(codes(result)).toContain('DOWN_PAYMENT_BELOW_MINIMUM');
  });
});

describe('electric scooter on a bank-style 2% per month reducing-balance plan', () => {
  const ev = DEMO_PRODUCTS.electricScooter;
  const deal: Deal = {
    ...productDealFields(ev),
    advance: { mode: 'percent', basisPoints: 1500 },
    months: 12,
    firstDueDate: '2027-03-01',
  };

  it('EMI 22,505 × 11 + 22,507.45; interest 32,062.45 (matches the database and an independent float check)', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.bankReducing, deal));
    expect(quote.input.downPayment).toBe(pkr(42_000));
    expect(quote.principal).toBe(pkr(238_000));
    expect(quote.regularInstallment).toBe(pkr(22_505));
    expect(quote.finalInstallment).toBe(pkr(22_507.45));
    expect(quote.charge).toBe(pkr(32_062.45));
    expect(quote.dueAtSigning).toBe(pkr(45_500)); // advance + 3,500 registration
  });

  it('interest falls every month and the balance ends at exactly zero', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.bankReducing, deal));
    const interest = quote.schedule.map((row) => row.chargePortion);
    expect(interest[0]).toBe(pkr(4_760)); // 238,000 × 2%
    expect(interest.every((value, index) => index === 0 || value < interest[index - 1])).toBe(true);
    expect(quote.schedule.at(-1)?.balanceAfter).toBe(0);
    expect(quote.schedule.reduce((sum, row) => sum + row.principalPortion, 0)).toBe(quote.principal);
  });

  it('is monthly only', () => {
    const result = createQuote({
      cashPrice: pkr(100_000), downPayment: pkr(20_000), method: 'reducing_balance_monthly', rateBasisPoints: 200,
      installmentCount: 12, frequency: 'every_14_days', firstDueDate: '2027-01-01',
    });
    expect(codes(result)).toContain('INVALID_FREQUENCY');
  });
});

describe('product rules', () => {
  it('bike registration is due at signing and never financed', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.motorcycleFlat, {
      ...productDealFields(DEMO_PRODUCTS.hondaCd70),
      advance: { mode: 'amount', amount: pkr(50_000) }, months: 12, firstDueDate: '2027-02-01',
    }));
    expect(quote.financedTotal).toBe(pkr(135_700));
    expect(quote.dueAtSigning).toBe(pkr(55_500)); // 50,000 + 2,000 file + 3,500 registration
    expect(quote.totalPayable).toBe(pkr(191_200));
  });

  it('PTA-only plans refuse non-PTA phones', () => {
    expect(planProductIssues(DEMO_PLANS.mobilePriceList, DEMO_PRODUCTS.nonPtaPhone))
      .toEqual(['This plan only finances PTA-approved phones.']);
    expect(planProductIssues(DEMO_PLANS.mobileZeroCharge, DEMO_PRODUCTS.nonPtaPhone)).toEqual([]);
    expect(planProductIssues(DEMO_PLANS.mobilePriceList, DEMO_PRODUCTS.redmi15c)).toEqual([]);
  });

  it('category plans refuse other categories', () => {
    expect(planProductIssues(DEMO_PLANS.motorcycleFlat, DEMO_PRODUCTS.redmi15c))
      .toEqual(['This plan does not cover this product category.']);
  });

  it('Islamic fixed-price plan: 25% of cash price, fixed at signing', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.islamicFixed, {
      ...productDealFields(DEMO_PRODUCTS.fridge),
      advance: { mode: 'amount', amount: pkr(30_000) }, months: 12, firstDueDate: '2027-01-15',
    }));
    expect(quote.charge).toBe(pkr(30_000));
    expect(quote.installmentPrice).toBe(pkr(150_000));
    expect(amounts(quote).every((amount) => amount === 10_000)).toBe(true);
  });
});

describe('other pricing methods', () => {
  it('appliance: 20% of cash price', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.appliancePercent, {
      cashPrice: pkr(120_000), advance: { mode: 'amount', amount: pkr(30_000) }, months: 12, firstDueDate: '2027-01-15',
    }));
    expect(quote.charge).toBe(pkr(24_000));
    expect(amounts(quote).every((amount) => amount === 9_500)).toBe(true);
  });

  it('percent of balance and upfront fee', () => {
    const quote = ok(createQuote({
      cashPrice: pkr(100_000), downPayment: pkr(20_000), method: 'percent_of_balance', rateBasisPoints: 2500,
      upfrontFee: pkr(1_500), installmentCount: 10, frequency: 'monthly', firstDueDate: '2027-01-01',
    }));
    expect(quote.charge).toBe(pkr(20_000));
    expect(quote.dueAtSigning).toBe(pkr(21_500));
    expect(quote.totalPayable).toBe(pkr(121_500));
  });

  it('flat monthly percent is monthly only', () => {
    const result = createQuote({
      cashPrice: pkr(100_000), downPayment: pkr(20_000), method: 'flat_monthly_percent', rateBasisPoints: 100,
      installmentCount: 10, frequency: 'weekly', firstDueDate: '2027-01-01',
    });
    expect(codes(result)).toContain('INVALID_FREQUENCY');
  });

  it('charge portions always sum to the charge and principal portions to the principal', () => {
    for (const months of DEMO_PLANS.motorcycleFlat.allowed_months) {
      const quote = ok(quotePlanDeal(DEMO_PLANS.motorcycleFlat, {
        cashPrice: pkr(165_000), advance: { mode: 'percent', basisPoints: 3000 }, months, firstDueDate: '2027-01-01',
      }));
      const sum = (key: 'chargePortion' | 'principalPortion' | 'amount') =>
        quote.schedule.reduce((total, row) => total + row[key], 0);
      expect(sum('chargePortion')).toBe(quote.charge);
      expect(sum('principalPortion')).toBe(quote.principal);
      expect(sum('amount')).toBe(quote.financedTotal);
      expect(quote.schedule.at(-1)?.balanceAfter).toBe(0);
      expect(quote.schedule.every((row) => row.principalPortion >= 0 && row.chargePortion >= 0)).toBe(true);
    }
  });
});

describe('helpers', () => {
  it('parsePercent reads up to two decimals as basis points', () => {
    expect(parsePercent('1.5')).toBe(150);
    expect(parsePercent(30)).toBe(3000);
    expect(parsePercent('1.555')).toBeNull();
    expect(parsePercent('-1')).toBeNull();
  });

  it('splitWithRounding refuses units too coarse for the total', () => {
    expect(splitWithRounding(pkr(250), 3, 10_000)).toEqual([10_000, 10_000, 5_000]);
    expect(splitWithRounding(pkr(150), 3, 10_000)).toBeNull();
    expect(splitWithRounding(pkr(35_000), 6, 100)).toEqual([583_300, 583_300, 583_300, 583_300, 583_300, 583_500]);
  });
});
