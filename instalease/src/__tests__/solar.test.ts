/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import type { Quote, QuoteResult } from '@/lib/domain/installments';
import {
  canCreateApplication,
  planOptions,
  priceListLookup,
  productDealFields,
  quotePlanDeal,
} from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import {
  describeSolar,
  estimateSolarSize,
  parseSolarAttributes,
  solarSiteNotes,
  type SolarAttributes,
} from '@/lib/domain/solar';

const pkr = (rupees: number) => Math.round(rupees * 100);
const ok = (result: QuoteResult): Quote => {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.quote;
};
const specs = (product: { attributes: Record<string, unknown> }) =>
  parseSolarAttributes(product.attributes) as SolarAttributes;
const priceFor = (productId: string) => (months: number) => priceListLookup(DEMO_PRICE_LIST, productId, months);

describe('solar vendor installments (sample figures from the product brief)', () => {
  const cases = [
    { product: DEMO_PRODUCTS.solar3kw, advance: 180_000, rows: [[12, 35_400, 604_800], [18, 25_200, 633_600]] },
    { product: DEMO_PRODUCTS.solar5kw, advance: 280_000, rows: [[12, 53_100, 917_200], [24, 29_800, 995_200]] },
    { product: DEMO_PRODUCTS.solar10kw, advance: 450_000, rows: [[12, 88_500, 1_512_000], [24, 49_500, 1_638_000]] },
  ] as const;

  for (const { product, advance, rows } of cases) {
    it(`${product.name}: advance ${advance.toLocaleString()} reproduces every monthly qist`, () => {
      for (const [months, monthly, total] of rows) {
        const quote = ok(quotePlanDeal(DEMO_PLANS.solarVendor, {
          ...productDealFields(product),
          advance: { mode: 'amount', amount: pkr(advance) },
          months,
          firstDueDate: '2027-01-05',
          installmentPrice: priceFor(product.product_id)(months),
        }));
        expect(quote.regularInstallment).toBe(pkr(monthly));
        expect(quote.finalInstallment).toBe(pkr(monthly));
        expect(quote.installmentPrice).toBe(pkr(total));
      }
    });
  }

  it('a tenure without a listed price is reported, not invented', () => {
    const options = planOptions(DEMO_PLANS.solarVendor, {
      ...productDealFields(DEMO_PRODUCTS.solar3kw),
      advance: { mode: 'amount', amount: pkr(180_000) },
      firstDueDate: '2027-01-05',
    }, priceFor(DEMO_PRODUCTS.solar3kw.product_id));
    const missing = options.find((option) => option.installmentCount === 24)?.result;
    expect(missing).toEqual({ ok: false, errors: [{ field: 'installmentPrice', code: 'PRICE_NOT_LISTED' }] });
  });
});

describe('solar via a partner bank (1.3% per month reducing, 25% down)', () => {
  const deal = {
    ...productDealFields(DEMO_PRODUCTS.solar5kw),
    advance: { mode: 'percent' as const, basisPoints: 2500 },
    months: 60,
    firstDueDate: '2027-01-05',
  };

  it('EMI matches an independent formula to the rupee and the balance clears exactly', () => {
    const quote = ok(quotePlanDeal(DEMO_PLANS.solarPartnerBank, deal));
    expect(quote.input.downPayment).toBe(pkr(205_000));
    const principal = 615_000;
    const r = 0.013;
    const emi = (principal * r * (1 + r) ** 60) / ((1 + r) ** 60 - 1);
    expect(quote.regularInstallment).toBe(pkr(Math.round(emi)));
    expect(quote.schedule.at(-1)?.balanceAfter).toBe(0);
    expect(quote.schedule.reduce((sum, row) => sum + row.principalPortion, 0)).toBe(pkr(principal));
  });

  it('can be quoted but not booked as a shop contract', () => {
    expect(canCreateApplication(DEMO_PLANS.solarPartnerBank)).toBe(false);
    expect(canCreateApplication(DEMO_PLANS.solarVendor)).toBe(true);
  });
});

describe('bill-to-size estimate', () => {
  const sizes = [3, 5, 10];

  it('Rs 45,000 bill at Rs 55/unit ≈ 818 units ≈ 6.8 kW → recommend the 10 kW listed system', () => {
    expect(estimateSolarSize({ monthlyBill: pkr(45_000) }, sizes)).toEqual({
      unitsPerMonth: 818, requiredKw: 6.8, recommendedKw: 10,
    });
  });

  it('uses units directly and the shop\'s own assumptions', () => {
    expect(estimateSolarSize({ monthlyUnits: 400 }, sizes)).toEqual({ unitsPerMonth: 400, requiredKw: 3.3, recommendedKw: 5 });
    expect(estimateSolarSize({ monthlyUnits: 400 }, sizes, { tariffPerUnit: 60, unitsPerKwMonth: 140 }))
      .toEqual({ unitsPerMonth: 400, requiredKw: 2.9, recommendedKw: 3 });
  });

  it('says when no listed system is large enough, and rejects nonsense input', () => {
    expect(estimateSolarSize({ monthlyUnits: 5000 }, sizes)?.recommendedKw).toBeNull();
    expect(estimateSolarSize({ monthlyBill: 0 }, sizes)).toBeNull();
    expect(estimateSolarSize({}, sizes)).toBeNull();
    expect(estimateSolarSize({ monthlyUnits: 400 }, sizes, { tariffPerUnit: 0, unitsPerKwMonth: 120 })).toBeNull();
  });
});

describe('site checks', () => {
  it('net metering on a single-phase meter needs an upgrade; approval takes time', () => {
    const { blockers, notes } = solarSiteNotes(specs(DEMO_PRODUCTS.solar5kw), { meterPhase: 'single', occupancy: 'owner' });
    expect(blockers).toEqual([]);
    expect(notes[0]).toMatch(/three-phase connection: apply for a meter upgrade/);
    expect(notes.some((note) => /green meter/.test(note))).toBe(true);
  });

  it('on-grid without battery warns about load-shedding and roof space', () => {
    const { notes } = solarSiteNotes(specs(DEMO_PRODUCTS.solar10kw), { meterPhase: 'three', occupancy: 'owner' });
    expect(notes).toEqual(expect.arrayContaining([
      'On-grid systems switch off during load-shedding unless a battery or UPS is added.',
      'Needs about 700 sq ft of shadow-free roof.',
    ]));
  });

  it('tenants need a landlord NOC and cannot use bank financing', () => {
    const vendor = solarSiteNotes(specs(DEMO_PRODUCTS.solar3kw), { meterPhase: 'single', occupancy: 'tenant' });
    expect(vendor.blockers).toEqual([]);
    expect(vendor.notes.some((note) => /landlord NOC/.test(note))).toBe(true);
    const bank = solarSiteNotes(specs(DEMO_PRODUCTS.solar3kw), { meterPhase: 'single', occupancy: 'tenant' }, { bankFinanced: true });
    expect(bank.blockers).toEqual(['Bank financing requires property ownership.']);
  });
});

describe('solar specs', () => {
  it('validates and describes specs', () => {
    expect(describeSolar(specs(DEMO_PRODUCTS.solar5kw)))
      .toBe('5 kW, Hybrid (with battery backup), battery included, net metering included');
    expect(parseSolarAttributes({ system_size_kw: 0, system_type: 'hybrid' })).toBeNull();
    expect(parseSolarAttributes({ system_size_kw: 5, system_type: 'wind' })).toBeNull();
    expect(parseSolarAttributes({ system_size_kw: 5.5, system_type: 'on_grid', roof_area_sqft: '400' }))
      .toEqual({ system_size_kw: 5.5, system_type: 'on_grid', net_metering_included: false, battery_included: false, roof_area_sqft: 400 });
  });
});
