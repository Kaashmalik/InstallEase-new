import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ContractApplicationForm } from '@/components/contracts/ContractApplicationForm';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';

declare const jest: typeof import('@jest/globals').jest;

const ALI = '123e4567-e89b-42d3-a456-426614174001';
const BILAL = '123e4567-e89b-42d3-a456-426614174002';
const G1 = '123e4567-e89b-42d3-a456-426614174011';
const G2 = '123e4567-e89b-42d3-a456-426614174012';
const G3 = '123e4567-e89b-42d3-a456-426614174013';

jest.mock('@/hooks/use-customers', () => ({
  useCustomers: () => ({ data: [
    { customer_id: ALI, full_name: 'Ali', cnic_number: '3520200000001', monthly_income: 60000 },
    { customer_id: BILAL, full_name: 'Bilal', cnic_number: '3520200000002', monthly_income: null },
  ] }),
}));
jest.mock('@/hooks/use-guarantors', () => ({
  useGuarantors: (customerId: string | null) => ({ data: customerId === ALI
    ? [{ guarantor_id: G1, full_name: 'Usman', relationship_to_customer: 'Brother' }]
    : customerId === BILAL
      ? [
        { guarantor_id: G2, full_name: 'Hamza', relationship_to_customer: 'Colleague' },
        { guarantor_id: G3, full_name: 'Kamran', relationship_to_customer: 'Uncle' },
      ]
      : [] }),
}));
jest.mock('@/hooks/use-financing', () => ({
  ApplicationError: class extends Error {},
  useProducts: () => ({ data: Object.values(jest.requireActual<typeof import('@/lib/domain/demo-scenarios')>(
    '@/lib/domain/demo-scenarios').DEMO_PRODUCTS) }),
  useFinancingPlans: () => ({ data: Object.values(jest.requireActual<typeof import('@/lib/domain/demo-scenarios')>(
    '@/lib/domain/demo-scenarios').DEMO_PLANS) }),
  usePriceList: () => ({ data: jest.requireActual<typeof import('@/lib/domain/demo-scenarios')>(
    '@/lib/domain/demo-scenarios').DEMO_PRICE_LIST }),
  useCreateApplication: () => ({ mutateAsync: (data: unknown) => mockCreate(data), isPending: false }),
}));
jest.mock('@/hooks/use-solar-operations', () => ({
  DEFAULT_SOLAR_SETTINGS: { tariffPerUnit: 55, unitsPerKwMonth: 120, pumpOversize: 1.3, custom: false },
  useSolarSettings: () => ({ data: undefined }),
}));
const mockCreate = jest.fn<(data: unknown) => Promise<unknown>>().mockResolvedValue({ contractId: 'c1' });

const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: jest.fn() });
});
afterAll(() => {
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});
beforeEach(() => {
  mockCreate.mockClear();
});

function choose(label: RegExp, option: RegExp) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: option }));
}

function tickDocuments(docs: readonly string[]) {
  for (const doc of docs) fireEvent.click(screen.getByRole('checkbox', { name: `${doc} collected and checked` }));
}

function aliRedmi({ guarantor = true, documents = true } = {}) {
  render(<ContractApplicationForm />);
  choose(/^Customer/, /^Ali -/);
  if (guarantor) fireEvent.click(screen.getByRole('checkbox', { name: /Usman/ }));
  choose(/^Product/, /^Redmi 15C/);
  choose(/^Financing Plan/, /price list/);
  if (documents) tickDocuments(DEMO_PLANS.mobilePriceList.documents_required);
  fireEvent.change(screen.getByRole('textbox', { name: /^Advance/ }), { target: { value: '10000' } });
  fireEvent.change(screen.getByLabelText(/First Due Date/), { target: { value: '2027-01-10' } });
  choose(/^Tenure/, /^6 months$/);
}

describe('Ali buys a Redmi 15C on installments', () => {
  it('previews 45,000 on installments: 10,000 advance, 5,833 × 5 + 5,835', () => {
    aliRedmi();
    expect(screen.getByText('Payment Plan Preview')).toBeTruthy();
    expect(screen.getAllByText('Rs 45,000.00').length).toBeGreaterThan(0); // total on installments
    expect(screen.getAllByText('Rs 13,000.00').length).toBeGreaterThan(0); // markup
    expect(screen.getAllByText('Rs 10,000.00').length).toBeGreaterThan(0); // due at signing
    expect(screen.getAllByText('Rs 5,833.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rs 5,835.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Handset: PTA approved')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Verification checklist' })).toBeTruthy();
  });

  it('lists every tenure from the shop price list', () => {
    aliRedmi();
    for (const months of [3, 6, 9, 12]) {
      expect(screen.getByRole('button', { name: `Choose ${months} months` })).toBeTruthy();
    }
    expect(screen.getByText('Rs 9,333.00 (last Rs 9,334.00)')).toBeTruthy();
  });

  it('submits the deal for the server to quote and verify', async () => {
    aliRedmi();
    fireEvent.click(screen.getByRole('button', { name: 'Create Application' }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      customerId: ALI,
      guarantorIds: [G1],
      planId: DEMO_PLANS.mobilePriceList.plan_id,
      productId: DEMO_PRODUCTS.redmi15c.product_id,
      advance: { mode: 'amount', value: '10000' },
      months: 6,
      firstDueDate: '2027-01-10',
      applicationKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      verification: { documentsCollected: DEMO_PLANS.mobilePriceList.documents_required, postDatedCheques: 0 },
    })));
  });

  it('requires the plan\'s guarantor before submitting', () => {
    aliRedmi({ guarantor: false });
    expect(screen.getByText(/Complete verification to continue/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create Application' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('requires every listed document to be collected', () => {
    aliRedmi({ documents: false });
    expect((screen.getByRole('button', { name: 'Create Application' }) as HTMLButtonElement).disabled).toBe(true);
    tickDocuments(DEMO_PLANS.mobilePriceList.documents_required);
    expect((screen.getByRole('button', { name: 'Create Application' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('refuses a non-PTA phone on the PTA-only plan', () => {
    render(<ContractApplicationForm />);
    choose(/^Product/, /non-PTA/);
    choose(/^Financing Plan/, /price list/);
    expect(screen.getByText('This plan only finances PTA-approved phones.')).toBeTruthy();
    expect(screen.getByText('Handset: Non-PTA')).toBeTruthy();
  });

  it('flags an advance below the plan minimum', () => {
    aliRedmi();
    fireEvent.change(screen.getByRole('textbox', { name: /^Advance/ }), { target: { value: '5000' } });
    expect(screen.getAllByText(/below this plan's minimum/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('only offers plans for the product category', () => {
    render(<ContractApplicationForm />);
    choose(/^Product/, /^Redmi 15C/);
    fireEvent.keyDown(screen.getByRole('combobox', { name: /^Financing Plan/ }), { key: 'Enter' });
    expect(screen.queryByRole('option', { name: /Bike/ })).toBeNull();
    expect(screen.getByRole('option', { name: /Mobile 0%/ })).toBeTruthy();
  });
});

describe('Bilal buys a Honda CD 70', () => {
  it('takes a 30% advance and compares tenures up to 60 months', () => {
    render(<ContractApplicationForm />);
    choose(/^Customer/, /^Bilal -/);
    fireEvent.click(screen.getByRole('checkbox', { name: /Hamza/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Kamran/ }));
    choose(/^Product/, /^Honda CD 70/);
    choose(/^Financing Plan/, /Bike/);
    tickDocuments(DEMO_PLANS.motorcycleFlat.documents_required);
    fireEvent.change(screen.getByLabelText(/Post-dated cheques received/), { target: { value: '1' } });
    expect(screen.getByText(/Registration and number plate: Rs 3,500.00 at signing/)).toBeTruthy();
    choose(/Advance type/, /% of cash/);
    fireEvent.change(screen.getByRole('textbox', { name: /^Advance/ }), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText(/First Due Date/), { target: { value: '2027-02-01' } });
    expect(screen.getByRole('button', { name: 'Choose 60 months' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Choose 12 months' }));
    expect(screen.getByText('= Rs 49,500.00')).toBeTruthy();
    expect(screen.getAllByText('Rs 11,360.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Rs 55,000.00')).toBeTruthy(); // due at signing: advance + 2,000 file + 3,500 registration
    expect(screen.getByText('Not assessed (no income on file)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create Application' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

it('warns that approval is disabled until financing terms are signed off', () => {
  render(<ContractApplicationForm />);
  expect(screen.getByRole('note').textContent).toMatch(/cannot be approved yet/);
});

it('keeps the demo price list consistent with the product', () => {
  const ids = new Set(Object.values(DEMO_PRODUCTS).map((product) => product.product_id));
  expect(DEMO_PRICE_LIST.every((row) => ids.has(row.product_id))).toBe(true);
});

describe('Solar on installments', () => {
  const submit = () => screen.getByRole('button', { name: 'Create Application' }) as HTMLButtonElement;

  it('sizes a system from the bill, then needs the site before submitting', async () => {
    render(<ContractApplicationForm />);
    choose(/^Customer/, /^Ali -/);
    fireEvent.click(screen.getByRole('checkbox', { name: /Usman/ }));
    fireEvent.change(screen.getByLabelText('Bill amount (Rs)'), { target: { value: '45000' } });
    expect(screen.getByText(/About 818 units a month → about 6.8 kW needed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    choose(/^Financing Plan/, /Solar easy installments/);
    tickDocuments(DEMO_PLANS.solarVendor.documents_required);
    fireEvent.change(screen.getByRole('textbox', { name: /^Advance/ }), { target: { value: '405000' } });
    fireEvent.change(screen.getByLabelText(/First Due Date/), { target: { value: '2027-01-10' } });
    choose(/^Tenure/, /^12 months$/);
    expect(screen.getAllByText('Rs 1,512,000.00').length).toBeGreaterThan(0);
    expect(submit().disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Electricity meter'), { target: { value: 'single' } });
    fireEvent.change(screen.getByLabelText('Property'), { target: { value: 'tenant' } });
    expect(screen.getByText(/apply for a meter upgrade/)).toBeTruthy();
    expect(screen.getByText(/landlord NOC is required/)).toBeTruthy();
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());
    await waitFor(() => expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      productId: DEMO_PRODUCTS.solar10kw.product_id,
      planId: DEMO_PLANS.solarVendor.plan_id,
      months: 12,
      site: { meterPhase: 'single', occupancy: 'tenant' },
    })));
  });

  it('shows partner-bank plans as estimates that cannot become applications', () => {
    render(<ContractApplicationForm />);
    choose(/^Product/, /^5 kW hybrid/);
    choose(/^Financing Plan/, /partner bank/);
    expect(screen.getByText(/Partner bank plan: this is an estimate/)).toBeTruthy();
    expect(submit().disabled).toBe(true);
  });
});
