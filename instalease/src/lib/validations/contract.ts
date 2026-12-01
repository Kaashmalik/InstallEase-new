/**
 * Contract Validation Schemas
 * 
 * Zod schemas for validating contract and installment application data.
 * 
 * @module lib/validations/contract
 */

import { z } from 'zod';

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

