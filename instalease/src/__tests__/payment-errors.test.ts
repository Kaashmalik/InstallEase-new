import { describe, expect, it } from '@jest/globals';
import { handlePaymentError, isNetworkError, PaymentErrorType } from '@/lib/utils/payment-errors';
import { paymentSchema } from '@/lib/validations/contract';

describe('payment input/error boundaries', () => {
  it.each([null, undefined, 42, 'failure', { code: 42, message: {} }])(
    'handles an unknown thrown value without another exception',
    value => {
      expect(isNetworkError(value)).toBe(false);
      expect(handlePaymentError(value).type).toBe(PaymentErrorType.UNKNOWN);
    },
  );
  it('identifies network errors and does not return raw provider messages', () => {
    expect(isNetworkError({ code: 'ECONNRESET' })).toBe(true);
    expect(handlePaymentError(new Error('JazzCash secret provider detail')).message).not.toContain('secret');
  });
  it('validates payment enums with the installed Zod API', () => {
    const input = {
      contract_id: '123e4567-e89b-42d3-a456-426614174000',
      amount: 500,
      gateway: 'cash',
      paid_by_type: 'customer',
    };
    expect(paymentSchema.safeParse(input).success).toBe(true);
    expect(paymentSchema.safeParse({ ...input, gateway: 'unsupported' }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...input, amount: NaN }).success).toBe(false);
  });
});
