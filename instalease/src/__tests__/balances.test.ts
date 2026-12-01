/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import {
  dbMoneyToPaisa,
  installmentOutstanding,
  summarizeBalances,
  type InstallmentBalanceInput,
} from '@/lib/domain/balances';

const inst = (overrides: Partial<InstallmentBalanceInput>): InstallmentBalanceInput => ({
  payment_status: 'pending',
  amount_due: 7500,
  late_fee: 0,
  amount_paid: 0,
  ...overrides,
});

describe('dbMoneyToPaisa', () => {
  it('converts numbers and DECIMAL strings exactly', () => {
    expect(dbMoneyToPaisa(7500)).toBe(750_000);
    expect(dbMoneyToPaisa('3333.34')).toBe(333_334);
    expect(dbMoneyToPaisa(0.1 + 0.2)).toBe(30);
  });

  it('treats missing values as zero', () => {
    expect(dbMoneyToPaisa(null)).toBe(0);
    expect(dbMoneyToPaisa(undefined)).toBe(0);
    expect(dbMoneyToPaisa('')).toBe(0);
  });

  it('rejects non-numeric values instead of producing NaN', () => {
    expect(() => dbMoneyToPaisa('abc')).toThrow(RangeError);
  });
});

describe('installmentOutstanding', () => {
  it('owes the full amount plus late fee when nothing is paid', () => {
    expect(installmentOutstanding(inst({ payment_status: 'overdue', late_fee: 375 }))).toBe(787_500);
  });

  it('reduces the balance by a partial payment', () => {
    expect(installmentOutstanding(inst({ payment_status: 'partial', amount_paid: '2500.50' }))).toBe(499_950);
  });

  it('never goes negative on overpayment', () => {
    expect(installmentOutstanding(inst({ payment_status: 'partial', amount_paid: 9000 }))).toBe(0);
  });

  it('owes nothing on paid or waived installments', () => {
    expect(installmentOutstanding(inst({ payment_status: 'paid', amount_paid: 0 }))).toBe(0);
    expect(installmentOutstanding(inst({ payment_status: 'waived' }))).toBe(0);
  });

  it('reads schemas without amount_paid as nothing paid', () => {
    expect(installmentOutstanding({ payment_status: 'pending', amount_due: '7500.00', late_fee: null })).toBe(750_000);
  });
});

describe('summarizeBalances', () => {
  it('splits open balances into overdue and current, ignoring closed rows', () => {
    const summary = summarizeBalances([
      inst({ payment_status: 'overdue', late_fee: 500, amount_paid: 1000 }), // 7000
      inst({ payment_status: 'partial', amount_paid: 2500 }),                 // 5000
      inst({ payment_status: 'pending' }),                                    // 7500
      inst({ payment_status: 'paid', amount_paid: 7500 }),                    // 0
    ]);
    expect(summary).toEqual({ total: 1_950_000, overdue: 700_000, current: 1_250_000 });
  });

  it('returns zeros for no installments', () => {
    expect(summarizeBalances([])).toEqual({ total: 0, overdue: 0, current: 0 });
  });
});
