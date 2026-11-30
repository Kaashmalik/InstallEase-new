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

describe('contract payment preview', () => {
  it('recalculates from the latest fields and clears the preview for invalid inputs', () => {
    render(<ContractApplicationForm />);
    const price = screen.getByLabelText(/Product Price/);
    const down = screen.getByLabelText(/Down Payment/);
    const months = screen.getByLabelText(/Total Months/);
    fireEvent.change(price, { target: { value: '120000' } });
    fireEvent.change(down, { target: { value: '30000' } });
    expect(screen.getByText('PKR 7,500')).toBeTruthy();
    fireEvent.change(months, { target: { value: '6' } });
    expect(screen.queryByText('PKR 7,500')).toBeNull();
    expect(screen.getByText('PKR 15,000')).toBeTruthy();
    fireEvent.change(price, { target: { value: '20000' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
    fireEvent.change(price, { target: { value: '' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('does not store a derived installment in an unvalidated hidden input', () => {
    const { container } = render(<ContractApplicationForm />);
    expect(container.querySelector('input[name="monthly_installment"]')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Product Price/), { target: { value: '120000' } });
    fireEvent.change(screen.getByLabelText(/Total Months/), { target: { value: '1.5' } });
    expect(screen.queryByText('Payment Plan Preview')).toBeNull();
  });

  it('clears an incompatible guarantor and submits the latest validated calculation', async () => {
    render(<ContractApplicationForm />);
    choose(/^Customer/, /^Alice -/);
    choose(/Guarantor/, /Alice guarantor/);
    choose(/^Customer/, /^Bob -/);
    expect(screen.getByRole('combobox', { name: /Guarantor/ }).textContent).toBe('None');
    choose(/Guarantor/, /^None$/); // Optional choice must never use an empty Radix value.
    fireEvent.change(screen.getByLabelText(/Product Name/), { target: { value: 'Test Phone' } });
    fireEvent.change(screen.getByLabelText(/Product Price/), { target: { value: '120000' } });
    fireEvent.change(screen.getByLabelText(/Down Payment/), { target: { value: '30000' } });
    fireEvent.change(screen.getByLabelText(/Total Months/), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Application' }));
    await waitFor(() => expect(mockCreateContract).toHaveBeenCalledWith(expect.objectContaining({
      customer_id: '123e4567-e89b-42d3-a456-426614174002',
      guarantor_id: null,
      monthly_installment: 15000,
      total_months: 6,
    })));
  });
});
