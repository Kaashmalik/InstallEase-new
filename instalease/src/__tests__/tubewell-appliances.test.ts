/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import type { Quote, QuoteResult } from '@/lib/domain/installments';
import {
  postDatedChequesRequired,
  productDealFields,
  quotePlanDeal,
  type Product,
} from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import {
  describeSolar,
  parseSolarAttributes,
  solarSiteComplete,
  solarSiteNotes,
  tubewellPanelKw,
  type SolarAttributes,
} from '@/lib/domain/solar';
import { applianceNotes, describeAppliance, parseApplianceAttributes } from '@/lib/domain/appliances';
import { productSpecs } from '@/lib/domain/product-specs';
import { buildAgentCatalog, parseCatalogCsv } from '@/lib/domain/catalog-io';

const pkr = (rupees: number) => Math.round(rupees * 100);
const ok = (result: QuoteResult): Quote => {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.quote;
};
const specsOf = (product: Product) => parseSolarAttributes(product.attributes) as SolarAttributes;
const quote = (product: Product, plan = DEMO_PLANS.applianceDealer, advancePercent = 20, months = 12) => ok(quotePlanDeal(plan, {
  ...productDealFields(product),
  advance: { mode: 'percent', basisPoints: advancePercent * 100 },
  months,
  firstDueDate: '2027-01-10',
}));

describe('solar tubewells', () => {
  it('parses pump specs and describes the system', () => {
    const specs = specsOf(DEMO_PRODUCTS.tubewell10hpSubmersible);
    expect(specs.tubewell).toEqual({
      pump_hp: 10, motor_type: 'submersible', motor_supply: 'ac', vfd_included: true, cable_meters: 100, max_head_ft: 250,
    });
    expect(describeSolar(specs)).toBe('10 HP submersible AC pump, 10 kW panels, VFD included, 100 m cable');
    expect(describeSolar(specsOf(DEMO_PRODUCTS.tubewell3hpDc))).toBe('3 HP submersible DC pump, 3 kW panels, DC controller, 60 m cable');
  });

  it('rejects incomplete pump specs', () => {
    const base = { system_size_kw: 5, system_type: 'off_grid', application: 'tubewell' };
    expect(parseSolarAttributes({ ...base })).toBeNull();
    expect(parseSolarAttributes({ ...base, tubewell: { pump_hp: 5, motor_type: 'jet', motor_supply: 'ac' } })).toBeNull();
    expect(parseSolarAttributes({ ...base, tubewell: { pump_hp: 5, motor_type: 'monoblock', motor_supply: 'ac', cable_meters: 'long' } })).toBeNull();
    expect(parseSolarAttributes({ ...base, application: 'boat' })).toBeNull();
  });

  it('sizes panels from pump horsepower', () => {
    expect(tubewellPanelKw(10)).toBe(9.7); // 10 × 0.746 × 1.3
    expect(tubewellPanelKw(3)).toBe(2.9);
  });

  it('blocks an AC pump without a VFD and flags small arrays, cable and land', () => {
    const noVfd = solarSiteNotes(specsOf(DEMO_PRODUCTS.tubewell7hpNoVfd), { meterPhase: 'unknown', occupancy: 'owner' });
    expect(noVfd.blockers).toEqual([expect.stringMatching(/needs a VFD/)]);

    const small = { ...specsOf(DEMO_PRODUCTS.tubewell10hpSubmersible), system_size_kw: 6 };
    const leased = solarSiteNotes(small, { meterPhase: 'unknown', occupancy: 'tenant' }, { bankFinanced: true });
    expect(leased.blockers).toEqual(['Bank financing requires land ownership.']);
    expect(leased.notes).toEqual(expect.arrayContaining([
      'Panels (6 kW) look small for a 10 HP pump; about 9.7 kW is typical.',
      'Includes 100 m of pump cable; confirm it reaches the pump depth.',
      expect.stringMatching(/Leased land/),
    ]));
    const dc = solarSiteNotes(specsOf(DEMO_PRODUCTS.tubewell3hpDc), { meterPhase: 'unknown', occupancy: 'owner' });
    expect(dc.blockers).toEqual([]);
  });

  it('needs only land occupancy for a tubewell, meter and occupancy for rooftop', () => {
    const pump = specsOf(DEMO_PRODUCTS.tubewell5hpMonoblock);
    expect(solarSiteComplete(pump, { meterPhase: 'unknown', occupancy: 'owner' })).toBe(true);
    expect(solarSiteComplete(pump, { meterPhase: 'three', occupancy: 'unknown' })).toBe(false);
    expect(solarSiteComplete(specsOf(DEMO_PRODUCTS.solar5kw), { meterPhase: 'unknown', occupancy: 'owner' })).toBe(false);
  });

  it('quotes a 10 HP tubewell: 30% advance, 2% flat per month, 12 months', () => {
    const q = quote(DEMO_PRODUCTS.tubewell10hpSubmersible, DEMO_PLANS.solarTubewell, 30, 12);
    expect(q.input.downPayment).toBe(pkr(435_000));
    expect(q.charge).toBe(pkr(243_600)); // 1,015,000 × 2% × 12
    expect(q.regularInstallment).toBe(pkr(104_880));
    expect(q.finalInstallment).toBe(pkr(104_920));
    expect(postDatedChequesRequired(DEMO_PLANS.solarTubewell, q.input.cashPrice)).toBe(2);
  });
});

describe('appliances', () => {
  it('describes specs and customer notes', () => {
    const fridge = parseApplianceAttributes(DEMO_PRODUCTS.fridgeInverter.attributes)!;
    expect(describeAppliance(fridge)).toBe('Refrigerator, 12 cu ft, inverter');
    expect(applianceNotes(fridge)).toEqual(['Warranty: 10-year compressor.']);
    const cooler = productSpecs(DEMO_PRODUCTS.airCooler);
    expect(cooler.description).toBe('Air cooler, 45 L tank');
    expect(cooler.notes).toEqual([
      'Stand sold separately', 'AC-only model: it will not run directly on solar/DC without an inverter.',
    ]);
    expect(parseApplianceAttributes({ appliance_type: 'spaceship' })).toBeNull();
    expect(productSpecs(DEMO_PRODUCTS.fridge)).toEqual({ description: null, notes: [], valid: true });
  });

  it('dealer formula: 20% advance, 3.5% flat per month on the balance', () => {
    const fridge = quote(DEMO_PRODUCTS.fridgeInverter, DEMO_PLANS.applianceDealer, 20, 6);
    expect(fridge.input.downPayment).toBe(pkr(18_200));
    expect(fridge.charge).toBe(pkr(15_288)); // 72,800 × 3.5% × 6
    expect(fridge.regularInstallment).toBe(pkr(14_680));
    expect(fridge.finalInstallment).toBe(pkr(14_688));

    const washer = quote(DEMO_PRODUCTS.frontLoad);
    expect(washer.charge).toBe(pkr(48_720)); // 116,000 × 3.5% × 12
    expect(washer.regularInstallment).toBe(pkr(13_730));
    expect(washer.finalInstallment).toBe(pkr(13_690));
  });

  it('asks for post-dated cheques only above the high-value amount', () => {
    const plan = DEMO_PLANS.applianceDealer;
    expect(postDatedChequesRequired(plan, pkr(91_000))).toBe(0);
    expect(postDatedChequesRequired(plan, pkr(100_000))).toBe(0);
    expect(postDatedChequesRequired(plan, pkr(145_000))).toBe(2);
    expect(postDatedChequesRequired({ ...plan, post_dated_cheques_required: 3 }, pkr(145_000))).toBe(3);
  });
});

describe('catalogue import and assistant export', () => {
  it('imports tubewell and appliance rows', () => {
    const { products, errors } = parseCatalogCsv([
      'name,category,cash_price,system_size_kw,solar_use,pump_hp,motor_type,motor_supply,vfd_included,pump_brand,cable_meters,appliance_type,capacity,warranty,product_notes',
      '10 HP tubewell,solar,1450000,10,tubewell,10,submersible,ac,yes,Generic,100,,,,',
      'Pump no motor type,solar,500000,5,tubewell,5,,ac,yes,,,,,,',
      'Fridge,appliance,91000,,,,,,,,,refrigerator,12 cu ft,10-year compressor,',
      'Cooler,appliance,32500,,,,,,,,,spaceship,,,',
      'Plain fan,appliance,8000,,,,,,,,,,,,',
    ].join('\n'));
    expect(products.map((p) => p.name)).toEqual(['10 HP tubewell', 'Fridge', 'Plain fan']);
    expect(products[0].attributes).toMatchObject({
      application: 'tubewell', system_type: 'off_grid',
      tubewell: { pump_hp: 10, motor_type: 'submersible', motor_supply: 'ac', vfd_included: true, pump_brand: 'Generic', cable_meters: 100 },
    });
    expect(products[1].attributes).toEqual({ appliance_type: 'refrigerator', capacity: '12 cu ft', warranty: '10-year compressor' });
    expect(products[2].attributes).toBeNull();
    expect(errors.map((e) => e.line)).toEqual([3, 5]);
    expect(errors[0].message).toMatch(/tubewell rows need/);
  });

  it('exports high-value cheques, appliance details and tubewell blockers', () => {
    const records = buildAgentCatalog(Object.values(DEMO_PRODUCTS), Object.values(DEMO_PLANS), DEMO_PRICE_LIST, '2027-01-10');
    const washer = records.find((r) => r.product.startsWith('9 kg') && r.plan === DEMO_PLANS.applianceDealer.name);
    expect(washer?.verification.postDatedCheques).toBe(2);
    expect(washer?.details).toBe('Washing machine, 9 kg, inverter');
    const fridge = records.find((r) => r.product.startsWith('12 cu ft') && r.plan === DEMO_PLANS.applianceDealer.name);
    expect(fridge?.verification.postDatedCheques).toBe(0);
    expect(fridge?.notes).toContain('Warranty: 10-year compressor.');
    const noVfd = records.find((r) => r.product.includes('no VFD') && r.plan === DEMO_PLANS.solarTubewell.name);
    expect(noVfd?.notes).toEqual(expect.arrayContaining([expect.stringMatching(/needs a VFD/)]));
  });
});
