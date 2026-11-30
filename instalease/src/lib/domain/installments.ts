/**
 * Installment quote engine (roadmap FIN-02, §5.3–5.4).
 *
 * - Money is integer paisa (1 PKR = 100 paisa); no floating-point arithmetic.
 * - Each installment is floor(total / count); the remainder goes to the final
 *   installment so the schedule sums exactly (no hidden residual).
 * - Due dates are calendar dates (`YYYY-MM-DD`), independent of server timezone.
 * - Only zero-charge and fixed-markup financing are implemented. Other methods
 *   (flat-rate, reducing-balance) need an approved formula first.
 *
 * Pure module: safe to run in the browser for previews, and on the server as
 * the authoritative calculation.
 */

export const CALCULATION_VERSION = 'installments-v1';

export type Paisa = number;
export type FinancingMethod = 'zero_charge' | 'fixed_markup';
export type Frequency = 'monthly' | 'weekly' | 'every_14_days';

export interface QuoteLimits {
  minInstallments: number;
  maxInstallments: number;
  /** Maximum fixed charge as basis points of financed principal (10000 = 100%). */
  maxChargeBasisPoints: number;
}

export const DEFAULT_LIMITS: QuoteLimits = {
  minInstallments: 1,
  maxInstallments: 60,
  maxChargeBasisPoints: 5000,
};

/** Upper bound keeps every intermediate value a safe integer. PKR 10 billion. */
export const MAX_AMOUNT_PAISA: Paisa = 1_000_000_000_000;

export interface QuoteInput {
  cashPrice: Paisa;
  downPayment: Paisa;
  method: FinancingMethod;
  /** Required for fixed_markup; must be 0 or omitted for zero_charge. */
  fixedCharge?: Paisa;
  installmentCount: number;
  frequency: Frequency;
  /** Explicit first due date, `YYYY-MM-DD`. */
  firstDueDate: string;
}

export interface ScheduledInstallment {
  number: number;
  dueDate: string;
  amount: Paisa;
  principalPortion: Paisa;
  chargePortion: Paisa;
  balanceAfter: Paisa;
}

export interface Quote {
  calculationVersion: typeof CALCULATION_VERSION;
  input: Readonly<QuoteInput>;
  principal: Paisa;
  charge: Paisa;
  financedTotal: Paisa;
  totalPayable: Paisa;
  regularInstallment: Paisa;
  finalInstallment: Paisa;
  schedule: ScheduledInstallment[];
}

export type QuoteErrorCode =
  | 'INVALID_AMOUNT'
  | 'DOWN_PAYMENT_EXCEEDS_PRICE'
  | 'CASH_SALE'
  | 'INVALID_COUNT'
  | 'COUNT_EXCEEDS_PRINCIPAL'
  | 'CHARGE_NOT_ALLOWED'
  | 'CHARGE_REQUIRED'
  | 'CHARGE_EXCEEDS_LIMIT'
  | 'INVALID_METHOD'
  | 'INVALID_FREQUENCY'
  | 'INVALID_DATE';

export interface QuoteError {
  field: keyof QuoteInput;
  code: QuoteErrorCode;
}

export type QuoteResult = { ok: true; quote: Quote } | { ok: false; errors: QuoteError[] };

const isAmount = (value: unknown): value is Paisa =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_AMOUNT_PAISA;

// ---------------------------------------------------------------------------
// Money helpers
// ---------------------------------------------------------------------------

/** Parse a PKR string/number with at most 2 decimals into paisa; null if invalid. */
export function parsePkr(value: unknown): Paisa | null {
  const text = typeof value === 'number'
    ? (Number.isFinite(value) ? String(value) : '')
    : typeof value === 'string' ? value.trim().replace(/,/g, '') : '';
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const paisa = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paisa <= MAX_AMOUNT_PAISA ? paisa : null;
}

/** Format paisa as PKR, e.g. `Rs 3,333.34`. */
export function formatPkr(paisa: Paisa, locale = 'en-PK'): string {
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100).toLocaleString(locale);
  return `${sign}Rs ${rupees}.${String(abs % 100).padStart(2, '0')}`;
}

/** Split `total` into `count` parts: equal floor parts, remainder on the last. */
export function splitEvenly(total: Paisa, count: number): Paisa[] {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? total - base * (count - 1) : base);
}

// ---------------------------------------------------------------------------
// Calendar helpers (pure date arithmetic on Y/M/D; no timezone involved)
// ---------------------------------------------------------------------------

interface CalendarDate { year: number; month: number; day: number }

export function parseCalendarDate(value: string): CalendarDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const formatDate = ({ year, month, day }: CalendarDate) =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

function addDays(date: CalendarDate, days: number): CalendarDate {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

/**
 * Month-end policy: if the first due date is the last day of its month, every
 * due date is the last day of its month (31 Jan → 28/29 Feb → 31 Mar).
 * Otherwise the anchor day is clamped to shorter months (30 Jan → 28 Feb → 30 Mar).
 */
function addMonths(first: CalendarDate, months: number): CalendarDate {
  const monthIndex = first.month - 1 + months;
  const year = first.year + Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const lastDay = daysInMonth(year, month);
  const anchoredToEnd = first.day === daysInMonth(first.year, first.month);
  return { year, month, day: anchoredToEnd ? lastDay : Math.min(first.day, lastDay) };
}

export function scheduleDates(firstDueDate: string, count: number, frequency: Frequency): string[] {
  const first = parseCalendarDate(firstDueDate);
  if (!first) throw new RangeError(`Invalid date: ${firstDueDate}`);
  return Array.from({ length: count }, (_, index) => {
    switch (frequency) {
      case 'monthly': return formatDate(addMonths(first, index));
      case 'weekly': return formatDate(addDays(first, index * 7));
      case 'every_14_days': return formatDate(addDays(first, index * 14));
    }
  });
}

// ---------------------------------------------------------------------------
// Quote
// ---------------------------------------------------------------------------

export function validateQuoteInput(input: QuoteInput, limits: QuoteLimits = DEFAULT_LIMITS): QuoteError[] {
  const errors: QuoteError[] = [];
  const charge = input.fixedCharge ?? 0;

  if (!isAmount(input.cashPrice) || input.cashPrice === 0) errors.push({ field: 'cashPrice', code: 'INVALID_AMOUNT' });
  if (!isAmount(input.downPayment)) errors.push({ field: 'downPayment', code: 'INVALID_AMOUNT' });
  if (!isAmount(charge)) errors.push({ field: 'fixedCharge', code: 'INVALID_AMOUNT' });
  if (input.method !== 'zero_charge' && input.method !== 'fixed_markup') {
    errors.push({ field: 'method', code: 'INVALID_METHOD' });
  }
  if (!['monthly', 'weekly', 'every_14_days'].includes(input.frequency)) {
    errors.push({ field: 'frequency', code: 'INVALID_FREQUENCY' });
  }
  if (typeof input.firstDueDate !== 'string' || !parseCalendarDate(input.firstDueDate)) {
    errors.push({ field: 'firstDueDate', code: 'INVALID_DATE' });
  }
  if (!Number.isInteger(input.installmentCount) ||
    input.installmentCount < limits.minInstallments ||
    input.installmentCount > limits.maxInstallments) {
    errors.push({ field: 'installmentCount', code: 'INVALID_COUNT' });
  }
  if (errors.length) return errors;

  if (input.downPayment > input.cashPrice) {
    errors.push({ field: 'downPayment', code: 'DOWN_PAYMENT_EXCEEDS_PRICE' });
    return errors;
  }
  const principal = input.cashPrice - input.downPayment;
  if (principal === 0) {
    // A fully paid sale is a cash sale, not an installment contract.
    errors.push({ field: 'downPayment', code: 'CASH_SALE' });
    return errors;
  }
  if (input.method === 'zero_charge' && charge !== 0) {
    errors.push({ field: 'fixedCharge', code: 'CHARGE_NOT_ALLOWED' });
  }
  if (input.method === 'fixed_markup') {
    if (charge === 0) errors.push({ field: 'fixedCharge', code: 'CHARGE_REQUIRED' });
    // charge / principal <= maxBp / 10000, in integers.
    else if (charge * 10_000 > principal * limits.maxChargeBasisPoints) {
      errors.push({ field: 'fixedCharge', code: 'CHARGE_EXCEEDS_LIMIT' });
    }
  }
  if (principal < input.installmentCount) {
    errors.push({ field: 'installmentCount', code: 'COUNT_EXCEEDS_PRINCIPAL' });
  }
  return errors;
}

export function createQuote(input: QuoteInput, limits: QuoteLimits = DEFAULT_LIMITS): QuoteResult {
  const errors = validateQuoteInput(input, limits);
  if (errors.length) return { ok: false, errors };

  const charge = input.method === 'fixed_markup' ? input.fixedCharge ?? 0 : 0;
  const principal = input.cashPrice - input.downPayment;
  const financedTotal = principal + charge;
  const count = input.installmentCount;

  const principalParts = splitEvenly(principal, count);
  const chargeParts = splitEvenly(charge, count);
  const dates = scheduleDates(input.firstDueDate, count, input.frequency);

  let balance = financedTotal;
  const schedule = dates.map((dueDate, index) => {
    const amount = principalParts[index] + chargeParts[index];
    balance -= amount;
    return {
      number: index + 1,
      dueDate,
      amount,
      principalPortion: principalParts[index],
      chargePortion: chargeParts[index],
      balanceAfter: balance,
    };
  });

  return {
    ok: true,
    quote: {
      calculationVersion: CALCULATION_VERSION,
      input: Object.freeze({ ...input, fixedCharge: charge }),
      principal,
      charge,
      financedTotal,
      totalPayable: input.downPayment + financedTotal,
      regularInstallment: schedule[0].amount,
      finalInstallment: schedule[count - 1].amount,
      schedule,
    },
  };
}
