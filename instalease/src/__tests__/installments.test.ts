/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import {
  CALCULATION_VERSION,
  createQuote,
  formatPkr,
  parsePkr,
  scheduleDates,
  splitEvenly,
  type QuoteInput,
} from '@/lib/domain/installments';

const pkr = (rupees: number) => rupees * 100;
const base: QuoteInput = {
  cashPrice: pkr(120_000),
  downPayment: pkr(30_000),
  method: 'zero_charge',
  installmentCount: 12,
  frequency: 'monthly',
  firstDueDate: '2027-01-15',
};

function quote(overrides: Partial<QuoteInput> = {}) {
  const result = createQuote({ ...base, ...overrides });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.quote;
}

const codes = (overrides: Partial<QuoteInput>) => {
  const result = createQuote({ ...base, ...overrides });
  return result.ok ? [] : result.errors.map(error => error.code);
};

describe('golden examples (MASTER_ROADMAP_2026 §5.3)', () => {
  it('zero-charge: 120,000 price, 30,000 down, 12 monthly', () => {
    const q = quote();
    expect(q.principal).toBe(pkr(90_000));
    expect(q.charge).toBe(0);
    expect(q.schedule.map(i => i.amount)).toEqual(Array(12).fill(pkr(7_500)));
    expect(q.totalPayable).toBe(pkr(120_000));
    expect(q.calculationVersion).toBe(CALCULATION_VERSION);
  });

  it('fixed markup: 9,000 charge', () => {
    const q = quote({ method: 'fixed_markup', fixedCharge: pkr(9_000) });
    expect(q.financedTotal).toBe(pkr(99_000));
    expect(q.schedule.every(i => i.amount === pkr(8_250))).toBe(true);
    expect(q.totalPayable).toBe(pkr(129_000));
    expect(q.schedule.reduce((sum, i) => sum + i.chargePortion, 0)).toBe(pkr(9_000));
  });

  it('rounding: 10,000 over 3 → 3,333.33 + 3,333.33 + 3,333.34', () => {
    const q = quote({ cashPrice: pkr(10_000), downPayment: 0, installmentCount: 3 });
    expect(q.schedule.map(i => i.amount)).toEqual([333_333, 333_333, 333_334]);
    expect(q.regularInstallment).toBe(333_333);
    expect(q.finalInstallment).toBe(333_334);
    expect(q.schedule.at(-1)?.balanceAfter).toBe(0);
  });

  it('price 150,000, down 30,000, zero charge → total charge is zero', () => {
    const q = quote({ cashPrice: pkr(150_000) });
    expect(q.charge).toBe(0);
    expect(q.totalPayable).toBe(pkr(150_000));
  });
});

describe('schedule invariants', () => {
  it('always sums exactly and ends at zero balance (randomised)', () => {
    let seed = 42;
    const next = (max: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) % max;
    for (let run = 0; run < 500; run++) {
      const cashPrice = 1_000 + next(500_000_000);
      const downPayment = next(cashPrice - 100);
      const principal = cashPrice - downPayment;
      const installmentCount = 1 + next(Math.min(60, principal));
      const fixedCharge = next(Math.floor(principal / 2)) + 1;
      const q = quote({ cashPrice, downPayment, installmentCount, method: 'fixed_markup', fixedCharge });
      const sum = q.schedule.reduce((total, i) => total + i.amount, 0);
      expect(sum).toBe(q.financedTotal);
      expect(q.schedule.at(-1)?.balanceAfter).toBe(0);
      expect(q.schedule.every(i => Number.isSafeInteger(i.amount) && i.amount > 0)).toBe(true);
      expect(q.schedule.every(i => i.amount === i.principalPortion + i.chargePortion)).toBe(true);
    }
  });

  it('splitEvenly puts the remainder on the last part only', () => {
    expect(splitEvenly(10, 3)).toEqual([3, 3, 4]);
    expect(splitEvenly(9, 3)).toEqual([3, 3, 3]);
    expect(splitEvenly(5, 1)).toEqual([5]);
  });

  it('freezes the input snapshot on the quote', () => {
    const q = quote();
    expect(Object.isFrozen(q.input)).toBe(true);
  });
});

describe('calendar policy (§5.4)', () => {
  it('month-end anchor: 31 Jan → 28/29 Feb → 31 Mar', () => {
    expect(scheduleDates('2027-01-31', 3, 'monthly')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(scheduleDates('2028-01-31', 2, 'monthly')).toEqual(['2028-01-31', '2028-02-29']);
  });

  it('last day of a short month anchors to month-end', () => {
    expect(scheduleDates('2027-02-28', 3, 'monthly')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('non-end anchor clamps then recovers: 30 Jan → 28 Feb → 30 Mar', () => {
    expect(scheduleDates('2027-01-30', 3, 'monthly')).toEqual(['2027-01-30', '2027-02-28', '2027-03-30']);
  });

  it('first due date is the first installment (no implicit +1 month)', () => {
    expect(quote().schedule[0].dueDate).toBe('2027-01-15');
  });

  it('crosses years', () => {
    expect(scheduleDates('2027-11-15', 3, 'monthly')).toEqual(['2027-11-15', '2027-12-15', '2028-01-15']);
  });

  it('weekly and every-14-days are fixed day steps', () => {
    expect(scheduleDates('2027-12-27', 2, 'weekly')).toEqual(['2027-12-27', '2028-01-03']);
    expect(scheduleDates('2028-02-20', 2, 'every_14_days')).toEqual(['2028-02-20', '2028-03-05']);
  });
});

describe('validation', () => {
  it('rejects invalid amounts', () => {
    expect(codes({ cashPrice: 0 })).toContain('INVALID_AMOUNT');
    expect(codes({ cashPrice: 1.5 })).toContain('INVALID_AMOUNT');
    expect(codes({ cashPrice: NaN })).toContain('INVALID_AMOUNT');
    expect(codes({ downPayment: -1 })).toContain('INVALID_AMOUNT');
    expect(codes({ cashPrice: Number.MAX_SAFE_INTEGER })).toContain('INVALID_AMOUNT');
  });

  it('treats full down payment as a cash sale', () => {
    expect(codes({ downPayment: base.cashPrice })).toEqual(['CASH_SALE']);
    expect(codes({ downPayment: base.cashPrice + 1 })).toEqual(['DOWN_PAYMENT_EXCEEDS_PRICE']);
  });

  it('enforces count bounds and minimum installment of 1 paisa', () => {
    expect(codes({ installmentCount: 0 })).toEqual(['INVALID_COUNT']);
    expect(codes({ installmentCount: 61 })).toEqual(['INVALID_COUNT']);
    expect(codes({ installmentCount: 2.5 })).toEqual(['INVALID_COUNT']);
    expect(codes({ cashPrice: 10, downPayment: 0, installmentCount: 12 })).toEqual(['COUNT_EXCEEDS_PRINCIPAL']);
  });

  it('enforces charge rules per method', () => {
    expect(codes({ fixedCharge: 100 })).toEqual(['CHARGE_NOT_ALLOWED']);
    expect(codes({ method: 'fixed_markup' })).toEqual(['CHARGE_REQUIRED']);
    expect(codes({ method: 'fixed_markup', fixedCharge: pkr(45_000) })).toEqual([]);
    expect(codes({ method: 'fixed_markup', fixedCharge: pkr(45_000) + 1 })).toEqual(['CHARGE_EXCEEDS_LIMIT']);
  });

  it('rejects unknown methods, frequencies and impossible dates', () => {
    expect(codes({ method: 'reducing_balance' as never })).toEqual(['INVALID_METHOD']);
    expect(codes({ frequency: 'daily' as never })).toEqual(['INVALID_FREQUENCY']);
    expect(codes({ firstDueDate: '2027-02-29' })).toEqual(['INVALID_DATE']);
    expect(codes({ firstDueDate: '15/01/2027' })).toEqual(['INVALID_DATE']);
  });
});

describe('money helpers', () => {
  it('parses PKR exactly', () => {
    expect(parsePkr('3,333.34')).toBe(333_334);
    expect(parsePkr('0.1')).toBe(10);
    expect(parsePkr(7500)).toBe(750_000);
    for (const bad of ['1.234', '-5', '1e3', 'abc', '', Infinity, null]) expect(parsePkr(bad)).toBeNull();
  });

  it('formats PKR', () => {
    expect(formatPkr(333_334)).toBe('Rs 3,333.34');
    expect(formatPkr(5)).toBe('Rs 0.05');
    expect(formatPkr(-150)).toBe('-Rs 1.50');
  });
});
