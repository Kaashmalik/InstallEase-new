import { beforeEach, describe, expect, it } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { fireEvent, render, screen } from '@testing-library/react';
import CustomersPage from '@/app/customers/page';

declare const jest: typeof import('@jest/globals').jest;

jest.mock('@/hooks/use-customers', () => ({
  useCustomers: () => ({
    data: [{
      customer_id: '123e4567-e89b-42d3-a456-426614174001',
      full_name: 'Alice',
      cnic_number: '1234512345671',
      phone: '03001234567',
      email: null,
      monthly_income: null,
    }],
    isLoading: false,
    error: null,
  }),
  useDeleteCustomer: () => ({ mutateAsync: mockDeleteCustomer }),
}));

jest.mock('@/components/customers/CustomerForm', () => ({
  CustomerForm: ({ customerId, onSuccess }: { customerId?: string | null; onSuccess?: () => void }) => (
    <div>
      <p>{customerId ? `Editing ${customerId}` : 'Creating a new customer'}</p>
      <button onClick={onSuccess}>Complete customer form</button>
    </div>
  ),
}));

jest.mock('@/components/customers/PortalAccessDialog', () => ({
  PortalAccessDialog: () => null,
}));

const mockDeleteCustomer = jest.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);

beforeEach(() => {
  mockDeleteCustomer.mockClear();
});

describe('customer dialog lifecycle', () => {
  it('opens the create form from Add Customer', () => {
    render(<CustomersPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Customer' }));

    expect(screen.getByRole('dialog', { name: 'Add New Customer' })).toBeVisible();
    expect(screen.getByText('Creating a new customer')).toBeVisible();
  });

  it('closes the form after a successful save', () => {
    render(<CustomersPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Customer' }));

    fireEvent.click(screen.getByRole('button', { name: 'Complete customer form' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('clears the edited customer when dismissed before creating another', () => {
    render(<CustomersPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alice' }));
    expect(screen.getByRole('dialog', { name: 'Edit Customer' })).toBeVisible();
    expect(screen.getByText('Editing 123e4567-e89b-42d3-a456-426614174001')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Customer' }));

    expect(screen.getByRole('dialog', { name: 'Add New Customer' })).toBeVisible();
    expect(screen.getByText('Creating a new customer')).toBeVisible();
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });
});
