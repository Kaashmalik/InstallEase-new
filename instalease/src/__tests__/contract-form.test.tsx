import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ContractApplicationForm } from '@/components/contracts/ContractApplicationForm';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/hooks/use-customers', () => ({
  useCustomers: () => ({ data: [
    { customer_id: '123e4567-e89b-42d3-a456-426614174001', full_name: 'Alice', cnic_number: '1234512345671' },
    { customer_id: '123e4567-e89b-42d3-a456-426614174002', full_name: 'Bob', cnic_number: '1234512345672' },
  ] }),
}));
jest.mock('@/hooks/use-guarantors', () => ({
  useGuarantors: (customerId: string) => ({ data: customerId?.endsWith('001') ? [
    { guarantor_id: '123e4567-e89b-42d3-a456-426614174003', full_name: 'Alice guarantor' },
  ] : [] }),
}));
jest.mock('@/hooks/use-contracts', () => ({
  useCreateContract: () => ({ mutateAsync: (data: unknown) => mockCreateContract(data) }),
}));
const mockCreateContract = jest.fn<(data: unknown) => Promise<void>>().mockResolvedValue(undefined);
const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: jest.fn() });
});
afterAll(() => {
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});
beforeEach(() => {
  mockCreateContract.mockClear();
});

function choose(label: RegExp, option: RegExp) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: option }));
}

function fillPlan({ price = '120000', down = '30000', months = '12', due = '2027-01-31' } = {}) {
  fireEvent.change(screen.getByLabelText(/Product Price/), { target: { value: price } });
  fireEvent.change(screen.getByLabelText(/Down Payment/), { target: { value: down } });
  fireEvent.change(screen.getByLabelText(/Total Months/), { target: { value: months } });
  fireEvent.change(screen.getByLabelText(/First Due Date/), { target: { value: due } });
}

describe('contract payment preview', () => {
  it('quotes exactly from the latest fields and clears the preview for invalid inputs', () => {
    render(<ContractApplicationForm />);
    fillPlan();
    expect(screen.getByText('Rs 7,500.00')).toBeTruthy();
    expect(screen.getByText('2027-01-31 → 2027-12-31')).toBeTruthy(); // month-end anchoring
    fireEvent.change(screen.getByLabelText(/Total Months/), { target: { value: '6' } });
    expect(screen.queryByText('Rs 7,500.00')).toBeNull();
    expect(screen.getByText('Rs 15,000.00')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Product Price/), { target: { value: '20000' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
    expect(screen.getByText(/Down payment cannot exceed the product price/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Product Price/), { target: { value: '' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('needs an explicit first due date before quoting', () => {
    render(<ContractApplicationForm />);
    fillPlan({ due: '' });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('puts the rounding remainder on the final installment', () => {
    render(<ContractApplicationForm />);
    fillPlan({ price: '10000', down: '0', months: '3' });
    expect(screen.getByText('Rs 3,333.33')).toBeTruthy();
    expect(screen.getByText('Rs 3,333.34')).toBeTruthy();
  });

  it('adds a fixed markup and enforces the charge cap', () => {
    render(<ContractApplicationForm />);
    fillPlan({ months: '6' });
    choose(/Financing Method/, /Fixed markup/);
    fireEvent.change(screen.getByLabelText(/Fixed Charge/), { target: { value: '9000' } });
    expect(screen.getByText('Rs 16,500.00')).toBeTruthy(); // (90,000 + 9,000) / 6
    fireEvent.change(screen.getByLabelText(/Fixed Charge/), { target: { value: '50000' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
    expect(screen.getByText(/exceeds the allowed limit/)).toBeTruthy();
  });

  it('does not store a derived installment in an unvalidated hidden input', () => {
    const { container } = render(<ContractApplicationForm />);
    expect(container.querySelector('input[name="monthly_installment"]')).toBeNull();
    fillPlan({ months: '1.5' });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('clears an incompatible guarantor and submits the latest validated quote', async () => {
    render(<ContractApplicationForm />);
    choose(/^Customer/, /^Alice -/);
    choose(/Guarantor/, /Alice guarantor/);
    choose(/^Customer/, /^Bob -/);
    expect(screen.getByRole('combobox', { name: /Guarantor/ }).textContent).toBe('None');
    choose(/Guarantor/, /^None$/); // Optional choice must never use an empty Radix value.
    fireEvent.change(screen.getByLabelText(/Product Name/), { target: { value: 'Test Phone' } });
    fillPlan({ months: '6' });
    fireEvent.click(screen.getByRole('button', { name: 'Create Application' }));
    await waitFor(() => expect(mockCreateContract).toHaveBeenCalledWith(expect.objectContaining({
      customer_id: '123e4567-e89b-42d3-a456-426614174002',
      guarantor_id: null,
      product_price: 120000,
      down_payment: 30000,
      interest_rate: 0,
      monthly_installment: 15000,
      total_months: 6,
    })));
  });

  it('warns that approval is disabled until financing terms are signed off', () => {
    render(<ContractApplicationForm />);
    expect(screen.getByRole('note').textContent).toMatch(/cannot be approved yet/);
  });
});
