/**
 * Contract Validation Schemas
 * 
 * Zod schemas for validating contract and installment application data.
 * 
 * @module lib/validations/contract
 */

import { z } from 'zod';

/** PKR amount with at most two decimals (converted to paisa by the quote engine). */
const pkrAmount = (label: string) => z
  .number({ error: `${label} is required` })
  .nonnegative(`${label} cannot be negative`)
  .max(10_000_000_000, `${label} is too large`)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, `${label} can have at most 2 decimals`);

/**
 * Contract application inputs for the `installments-v1` quote engine
 * (`@/lib/domain/installments`). Cross-field rules (charge caps, cash sale,
 * minimum principal) are enforced by the engine itself.
 */
export const contractSchema = z.object({
  customer_id: z.string().uuid('Invalid customer ID'),
  guarantor_id: z.string().uuid('Invalid guarantor ID').optional().or(z.null()),
  product_name: z
    .string()
    .min(2, 'Product name must be at least 2 characters')
    .max(255, 'Product name must not exceed 255 characters'),
  product_price: pkrAmount('Product price').refine((value) => value > 0, 'Product price must be positive'),
  down_payment: pkrAmount('Down payment'),
  method: z.enum(['zero_charge', 'fixed_markup'], { error: 'Choose a financing method' }),
  fixed_charge: pkrAmount('Fixed charge'),
  total_months: z
    .number()
    .int('Total months must be a whole number')
    .min(1, 'Total months must be at least 1')
    .max(60, 'Total months cannot exceed 60'),
  first_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the first due date'),
}).refine(
  (data) => data.down_payment <= data.product_price,
  {
    message: 'Down payment cannot exceed product price',
    path: ['down_payment'],
  }
);

export type ContractFormData = z.infer<typeof contractSchema>;

/**
 * Payment validation schema
 */
export const paymentSchema = z.object({
  contract_id: z.string().uuid('Invalid contract ID'),
  installment_id: z.string().uuid('Invalid installment ID').optional().or(z.null()),
  amount: z
    .number()
    .positive('Amount must be positive')
    .min(0.01, 'Amount must be at least 0.01'),
  paid_by_type: z.enum(['customer', 'guarantor'], {
    error: 'Must be either customer or guarantor',
  }),
  gateway: z.enum(['jazzcash', 'easypaisa', 'raast', 'manual', 'cash'], {
    error: 'Invalid payment gateway',
  }),
  transaction_id: z.string().optional().or(z.literal('')),
});

export type PaymentFormData = z.infer<typeof paymentSchema>;

