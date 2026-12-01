/** @jest-environment node */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { POST } from '@/app/api/contracts/route';
import { POST as QUOTE } from '@/app/api/quotes/route';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import { PARTNER_BANK_NOTICE } from '@/lib/domain/financing-plans';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/server', () => ({ createServerClient: jest.fn() }));

type Row = Record<string, unknown>;
let user: { id: string } | null;
let tables: Record<string, Row[]>;
let rpcResult: { data: unknown; error: { code: string; message: string } | null };
const rpc = jest.fn<(name: string, args: Row) => Promise<typeof rpcResult>>(async () => rpcResult);

/** Minimal PostgREST stand-in: eq filters and maybeSingle over in-memory rows. */
function from(table: string) {
  const filters: [string, unknown][] = [];
  const rows = () => (tables[table] ?? []).filter((row) => filters.every(([key, value]) => row[key] === value));
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: rows(), error: null }),
  };
  return query;
}

beforeEach(() => {
  user = { id: 'u1' };
  tables = {
    users: [{ user_id: 'u1', role: 'sales_rep', shop_id: 'shop-a', is_active: true }],
    financing_plans: Object.values(DEMO_PLANS).map((plan) => ({ ...plan })),
    products: Object.values(DEMO_PRODUCTS).map((product) => ({ ...product })),
    product_installment_prices: DEMO_PRICE_LIST.map((price) => ({ ...price })),
  };
  rpcResult = { data: 'contract-1', error: null };
  rpc.mockClear();
  jest.mocked(createServerClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from,
    rpc,
  } as unknown as Awaited<ReturnType<typeof createServerClient>>);
});

const post = (handler: (request: NextRequest) => Promise<Response>, body: unknown) =>
  handler(new NextRequest('http://localhost/api', { method: 'POST', body: JSON.stringify(body) }));

const aliRedmi = {
  applicationKey: '7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1a01',
  customerId: '7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1a02',
  guarantorIds: ['7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1a03'],
  planId: DEMO_PLANS.mobilePriceList.plan_id,
  productId: DEMO_PRODUCTS.redmi15c.product_id,
  advance: { mode: 'amount', value: '10000' },
  months: 6,
  firstDueDate: '2027-01-10',
  verification: { documentsCollected: DEMO_PLANS.mobilePriceList.documents_required, postDatedCheques: 0 },
};

const bikeVerification = { documentsCollected: DEMO_PLANS.motorcycleFlat.documents_required, postDatedCheques: 1 };

describe('POST /api/contracts', () => {
  it('rejects anonymous callers and customers', async () => {
    user = null;
    expect((await post(POST, aliRedmi)).status).toBe(401);
    user = { id: 'u1' };
    tables.users[0].role = 'customer';
    expect((await post(POST, aliRedmi)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends the server quote for Ali\'s Redmi deal to the database', async () => {
    const response = await post(POST, aliRedmi);
    expect(response.status).toBe(201);
    expect(rpc).toHaveBeenCalledWith('create_contract_application', {
      p_application: expect.objectContaining({
        application_key: aliRedmi.applicationKey,
        plan_version: 1,
        cash_price: 3_200_000,
        down_payment: 1_000_000,
        charge: 1_300_000,
        upfront_fee: 0,
        regular_installment: 583_300,
        final_installment: 583_500,
        calculation_version: 'installments-v2',
      }),
    });
  });

  it('quotes a 30% advance on the CD 70 with file charges', async () => {
    await post(POST, {
      ...aliRedmi,
      guarantorIds: [aliRedmi.guarantorIds[0], '7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1a04'],
      planId: DEMO_PLANS.motorcycleFlat.plan_id,
      productId: DEMO_PRODUCTS.hondaCd70.product_id,
      advance: { mode: 'percent', value: '30' },
      months: 12,
      verification: bikeVerification,
    });
    expect(rpc.mock.calls[0][1]).toEqual({
      p_application: expect.objectContaining({
        down_payment: 4_950_000, charge: 2_079_000, upfront_fee: 550_000, // 2,000 file + 3,500 registration
        regular_installment: 1_136_000, final_installment: 1_133_000,
      }),
    });
  });

  it('rejects plan rule violations before calling the database', async () => {
    const low = await post(POST, { ...aliRedmi, advance: { mode: 'amount', value: '5000' } });
    expect(low.status).toBe(422);
    expect(await low.json()).toEqual({ errors: [{ field: 'downPayment', code: 'DOWN_PAYMENT_BELOW_MINIMUM' }] });

    const noGuarantor = await post(POST, { ...aliRedmi, guarantorIds: [] });
    expect(noGuarantor.status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects malformed requests and unknown plans', async () => {
    expect((await post(POST, { ...aliRedmi, advance: { mode: 'percent', value: '150' } })).status).toBe(400);
    expect((await post(POST, { ...aliRedmi, months: 6.5 })).status).toBe(400);
    expect((await post(POST, { ...aliRedmi, planId: '7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1aff' })).status).toBe(404);
  });

  it('refuses a plan for another category or a non-PTA phone on a PTA-only plan', async () => {
    const category = await post(POST, { ...aliRedmi, planId: DEMO_PLANS.motorcycleFlat.plan_id });
    expect(category.status).toBe(422);
    const nonPta = await post(POST, { ...aliRedmi, productId: DEMO_PRODUCTS.nonPtaPhone.product_id });
    expect(nonPta.status).toBe(422);
    expect(await nonPta.json()).toEqual({ error: 'This plan only finances PTA-approved phones.' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('requires every listed document and the post-dated cheques', async () => {
    const docs = await post(POST, { ...aliRedmi, verification: { documentsCollected: ['Customer CNIC copy'], postDatedCheques: 0 } });
    expect(docs.status).toBe(422);
    expect(((await docs.json()) as { error: string }).error).toMatch(/Documents not collected: Guarantor CNIC copy, Customer photo/);

    const cheques = await post(POST, {
      ...aliRedmi,
      guarantorIds: [aliRedmi.guarantorIds[0], '7d0c6f2e-6a51-4c55-9a1e-2f6f0b0d1a04'],
      planId: DEMO_PLANS.motorcycleFlat.plan_id,
      productId: DEMO_PRODUCTS.hondaCd70.product_id,
      months: 12,
      advance: { mode: 'amount', value: '50000' },
      verification: { ...bikeVerification, postDatedCheques: 0 },
    });
    expect(cheques.status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends a bank-style reducing-balance EV deal with the checklist', async () => {
    const response = await post(POST, {
      ...aliRedmi,
      planId: DEMO_PLANS.bankReducing.plan_id,
      productId: DEMO_PRODUCTS.electricScooter.product_id,
      advance: { mode: 'percent', value: '15' },
      months: 12,
      verification: { documentsCollected: DEMO_PLANS.bankReducing.documents_required, postDatedCheques: 6 },
    });
    expect(response.status).toBe(201);
    expect(rpc.mock.calls[0][1]).toEqual({
      p_application: expect.objectContaining({
        down_payment: 4_200_000, charge: 3_206_245, upfront_fee: 350_000,
        regular_installment: 2_250_500, final_installment: 2_250_745, post_dated_cheques: 6,
      }),
    });
  });

  const solarDeal = {
    ...aliRedmi,
    planId: DEMO_PLANS.solarVendor.plan_id,
    productId: DEMO_PRODUCTS.solar5kw.product_id,
    advance: { mode: 'amount', value: '273000' },
    months: 12,
    verification: { documentsCollected: DEMO_PLANS.solarVendor.documents_required, postDatedCheques: 0 },
    site: { meterPhase: 'single', occupancy: 'owner' },
  };

  it('quotes a 5 kW solar system from the vendor price list with site notes in the snapshot', async () => {
    expect((await post(POST, solarDeal)).status).toBe(201);
    const sent = rpc.mock.calls[0][1].p_application as Row & { snapshot: Row };
    expect(sent).toMatchObject({ cash_price: 82_000_000, down_payment: 27_300_000, charge: 9_720_000 });
    expect(sent.snapshot.site).toEqual(solarDeal.site);
    expect(sent.snapshot.siteNotes).toEqual(expect.arrayContaining([
      expect.stringMatching(/three-phase connection: apply for a meter upgrade/),
    ]));
  });

  it('requires the solar site and refuses partner-bank plans', async () => {
    const noSite = await post(POST, { ...solarDeal, site: undefined });
    expect(noSite.status).toBe(422);
    expect((await noSite.json()).error).toMatch(/meter phase and property occupancy/);
    const unknown = await post(POST, { ...solarDeal, site: { meterPhase: 'unknown', occupancy: 'owner' } });
    expect(unknown.status).toBe(422);

    const bank = await post(POST, {
      ...solarDeal, planId: DEMO_PLANS.solarPartnerBank.plan_id, months: 36,
      verification: { documentsCollected: DEMO_PLANS.solarPartnerBank.documents_required, postDatedCheques: 0 },
    });
    expect(bank.status).toBe(422);
    expect((await bank.json()).error).toBe(PARTNER_BANK_NOTICE);
    expect(rpc).not.toHaveBeenCalled();
  });

  const tubewellDeal = {
    ...aliRedmi,
    planId: DEMO_PLANS.solarTubewell.plan_id,
    productId: DEMO_PRODUCTS.tubewell10hpSubmersible.product_id,
    advance: { mode: 'percent', value: '30' },
    months: 12,
    verification: { documentsCollected: DEMO_PLANS.solarTubewell.documents_required, postDatedCheques: 2 },
    site: { meterPhase: 'unknown', occupancy: 'owner' },
  };

  it('books a solar tubewell with land occupancy only, and refuses an AC pump without a VFD', async () => {
    expect((await post(POST, tubewellDeal)).status).toBe(201);
    expect(rpc.mock.calls[0][1].p_application).toMatchObject({ charge: 24_360_000, post_dated_cheques: 2 });

    const noLand = await post(POST, { ...tubewellDeal, site: { meterPhase: 'unknown', occupancy: 'unknown' } });
    expect((await noLand.json()).error).toMatch(/owns or leases the land/);
    const noVfd = await post(POST, { ...tubewellDeal, productId: DEMO_PRODUCTS.tubewell7hpNoVfd.product_id });
    expect(noVfd.status).toBe(422);
    expect((await noVfd.json()).error).toMatch(/needs a VFD/);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('books a harvest plan: 4 payments 6 months apart, markup for all 24 months', async () => {
    const harvest = { ...tubewellDeal, planId: DEMO_PLANS.tubewellHarvest.plan_id, months: 4 };
    expect((await post(POST, harvest)).status).toBe(201);
    const application = rpc.mock.calls[0][1].p_application as { snapshot: { quote: { schedule: { dueDate: string }[] } } };
    expect(application).toMatchObject({
      months: 4, charge: 48_720_000, regular_installment: 37_555_000, final_installment: 37_555_000,
    });
    const [first, second] = application.snapshot.quote.schedule;
    expect(Number(second.dueDate.slice(5, 7)) - Number(first.dueDate.slice(5, 7))).toBe(6);
    expect((await post(POST, { ...harvest, months: 12 })).status).toBe(422); // 12 payments not offered
  });

  it('requires the high-value cheques for an appliance above Rs 100,000', async () => {
    const washer = {
      ...aliRedmi,
      planId: DEMO_PLANS.applianceDealer.plan_id,
      productId: DEMO_PRODUCTS.frontLoad.product_id,
      advance: { mode: 'percent', value: '20' },
      months: 12,
      verification: { documentsCollected: DEMO_PLANS.applianceDealer.documents_required, postDatedCheques: 0 },
    };
    const refused = await post(POST, washer);
    expect(refused.status).toBe(422);
    expect((await refused.json()).error).toBe('This deal requires 2 post-dated cheque(s).');
    expect((await post(POST, { ...washer, verification: { ...washer.verification, postDatedCheques: 2 } })).status).toBe(201);
  });

  it('maps database refusals without leaking internals', async () => {
    rpcResult = { data: null, error: { code: '22023', message: 'The financing plan changed; quote again' } };
    const stale = await post(POST, aliRedmi);
    expect(stale.status).toBe(422);
    expect(await stale.json()).toEqual({ error: 'The financing plan changed; quote again' });

    rpcResult = { data: null, error: { code: 'XX000', message: 'internal detail' } };
    const failed = await post(POST, aliRedmi);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: 'Could not create the application' });
  });
});

describe('POST /api/quotes with a plan', () => {
  it('returns every bike tenure for a 50,000 advance', async () => {
    const response = await post(QUOTE, {
      planId: DEMO_PLANS.motorcycleFlat.plan_id,
      productId: DEMO_PRODUCTS.hondaCd70.product_id,
      advance: { mode: 'amount', value: '50000' },
      firstDueDate: '2027-02-01',
    });
    const body = await response.json() as { options: { installmentCount: number; result: { ok: boolean } }[] };
    expect(response.status).toBe(200);
    expect(body.options.map((option) => option.installmentCount)).toEqual([6, 12, 18, 24, 36, 48, 60]);
    expect(body.options.every((option) => option.result.ok)).toBe(true);
  });

  it('quotes a chosen tenure from the price list', async () => {
    const response = await post(QUOTE, {
      planId: DEMO_PLANS.mobilePriceList.plan_id,
      productId: DEMO_PRODUCTS.redmi15c.product_id,
      advance: { mode: 'amount', value: '10000' },
      firstDueDate: '2027-01-10',
      months: 6,
    });
    const body = await response.json() as { planVersion: number; quote: { regularInstallment: number } };
    expect(body.planVersion).toBe(1);
    expect(body.quote.regularInstallment).toBe(583_300);
  });
});
