/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { buildAgentCatalog, CATALOG_CSV_TEMPLATE, parseCatalogCsv, parseCsv } from '@/lib/domain/catalog-io';
import { minimumAdvanceFor, PARTNER_BANK_NOTICE } from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';

describe('parseCsv', () => {
  it('handles quotes, embedded commas, doubled quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });
});

describe('parseCatalogCsv', () => {
  it('imports the template: products, PTA status, one-time charges and price lists', () => {
    const { products, errors } = parseCatalogCsv(CATALOG_CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(products).toHaveLength(3);
    expect(products[0]).toMatchObject({
      name: 'Redmi 15C', category: 'mobile', cashPrice: 3_200_000, ptaStatus: 'approved',
      prices: [
        { months: 3, installmentPrice: 3_800_000 },
        { months: 6, installmentPrice: 4_500_000 },
        { months: 9, installmentPrice: 4_800_000 },
        { months: 12, installmentPrice: 5_200_000 },
      ],
    });
    expect(products[1]).toMatchObject({
      name: 'Honda CD 70', category: 'motorcycle', ptaStatus: 'not_applicable',
      oneTimeCharges: 350_000, oneTimeChargesLabel: 'Registration and number plate', prices: [], attributes: null,
    });
    expect(products[2]).toMatchObject({
      category: 'solar', cashPrice: 82_000_000,
      attributes: {
        system_size_kw: 5, system_type: 'hybrid', net_metering_included: true, battery_included: true,
        roof_area_sqft: 350, ideal_load: '2 ACs, fridge, fans',
      },
      prices: [{ months: 12, installmentPrice: 91_720_000 }],
    });
  });

  it('requires valid specs on solar rows', () => {
    const { products, errors } = parseCatalogCsv([
      'name,category,cash_price,system_size_kw,system_type,roof_area_sqft',
      '3 kW,solar,540000,3,on_grid,',
      'No size,solar,540000,,hybrid,',
      'Bad type,solar,540000,5,grid_tie,',
      'Bad roof,solar,540000,5,hybrid,12.5',
    ].join('\n'));
    expect(products.map((p) => p.attributes)).toEqual([{
      system_size_kw: 3, system_type: 'on_grid', net_metering_included: false, battery_included: false,
    }]);
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5]);
    expect(errors[0].message).toMatch(/solar rows need system_size_kw/);
  });

  it('reports every invalid row by line and imports none of them', () => {
    const csv = [
      'name,category,cash_price,pta_status,price_6,price_99',
      'Phone A,mobile,30000,approved,40000,1',
      'Phone A,mobile,30000,approved,,',          // duplicate
      'X,mobile,abc,,,',                          // short name, bad price, missing PTA
      'Fan,kitchen,5000,,,',                      // bad category
      'Phone B,mobile,30000,non_pta,20000,',      // installment price below cash
      '"Bike, 125cc",motorcycle,"250,000",,300000,',
    ].join('\n');
    const { products, errors } = parseCatalogCsv(csv);
    expect(products.map((p) => p.name)).toEqual(['Phone A', 'Bike, 125cc']);
    expect(products[1].cashPrice).toBe(25_000_000);
    expect(products[0].prices).toEqual([{ months: 6, installmentPrice: 4_000_000 }]); // price_99 ignored
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    expect(errors[1].message).toMatch(/name must be 2–200 characters; cash_price must be a positive amount; pta_status is required/);
    expect(errors[3].message).toMatch(/price_6 is below the cash price/);
  });

  it('requires the key columns', () => {
    expect(parseCatalogCsv('name,brand\nA,B').errors).toEqual([
      { line: 1, message: 'Missing column: category' },
      { line: 1, message: 'Missing column: cash_price' },
    ]);
    expect(parseCatalogCsv('').errors).toEqual([{ line: 1, message: 'The file is empty.' }]);
  });
});

describe('buildAgentCatalog', () => {
  const records = buildAgentCatalog(
    Object.values(DEMO_PRODUCTS), Object.values(DEMO_PLANS), DEMO_PRICE_LIST, '2027-01-10');

  it('quotes each product on every plan that may finance it, at the minimum advance', () => {
    const redmi = records.find((r) => r.product.startsWith('Redmi') && r.plan.includes('price list'));
    expect(redmi).toMatchObject({
      cashPrice: 'Rs 32,000.00',
      minimumAdvance: 'Rs 8,000.00',
      ptaStatus: 'approved',
      verification: { guarantors: 1, postDatedCheques: 0 },
    });
    expect(redmi?.tenures.map((t) => [t.months, t.monthly])).toEqual([
      [3, 'Rs 10,000.00'], [6, 'Rs 6,167.00'], [9, 'Rs 4,444.00'], [12, 'Rs 3,667.00'],
    ]);
  });

  it('skips plans the product may not use and states edge cases', () => {
    expect(records.some((r) => r.product.includes('non-PTA') && r.plan.includes('price list'))).toBe(false);
    const bike = records.find((r) => r.product.startsWith('Honda') && r.plan.startsWith('Bike'));
    expect(bike?.verification).toEqual({
      guarantors: 2, documents: DEMO_PLANS.motorcycleFlat.documents_required, postDatedCheques: 1,
    });
    expect(bike?.notes).toContain('Registration and number plate of Rs 3,500.00 are due at signing.');
    expect(records.find((r) => r.islamic)?.notes).toContain('Islamic plan: the sale price is fixed at signing.');
  });

  it('describes solar systems, their site notes and partner-bank referrals', () => {
    const vendor = records.find((r) => r.product.startsWith('10 kW') && r.plan === DEMO_PLANS.solarVendor.name);
    expect(vendor?.solar).toBe('10 kW, On-grid (net metering), net metering included');
    expect(vendor?.tenures.map((t) => t.months)).toEqual([12, 24]);
    expect(vendor?.notes).toEqual(expect.arrayContaining([
      'On-grid systems switch off during load-shedding unless a battery or UPS is added.',
      'Needs about 700 sq ft of shadow-free roof.',
    ]));
    const bank = records.find((r) => r.product.startsWith('10 kW') && r.financedBy === 'partner_bank');
    expect(bank?.tenures.map((t) => t.months)).toEqual([36, 60]);
    expect(bank?.notes).toEqual(expect.arrayContaining([
      'Bank financing requires property ownership.', PARTNER_BANK_NOTICE,
    ]));
  });

  it('never invents prices: price-list tenures without a listed price are left out', () => {
    expect(records.every((r) => r.tenures.length > 0)).toBe(true);
  });

  it('minimum advance rounds up to the plan unit', () => {
    expect(minimumAdvanceFor(DEMO_PLANS.motorcycleFlat, 16_500_000)).toBe(3_300_000);
    expect(minimumAdvanceFor({ ...DEMO_PLANS.motorcycleFlat, min_advance_basis_points: 2001 }, 16_500_001))
      .toBe(3_302_000);
  });
});
