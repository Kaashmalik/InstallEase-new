/**
 * Installment quote engine (roadmap FIN-02, §5.3–5.4).
 *
 * - Money is integer paisa (1 PKR = 100 paisa); no floating-point arithmetic.
 *   Percentages are basis points (100 bp = 1%) and round half-up to the paisa.
 * - Pricing methods (how a shop states the deal):
 *     zero_charge           — balance only
 *     fixed_markup          — fixed charge amount
 *     installment_price     — total price on installments (cash 32,000 → 45,000)
 *     percent_of_cash_price — charge = cash price × rate
 *     percent_of_balance    — charge = (cash price − advance) × rate
 *     flat_monthly_percent  — charge = balance × rate × months of the term
 *                             (monthly, or harvest: every 6 months, where the
 *                             term is payments × 6 months)
 *     reducing_balance_monthly — bank-style amortization: rate per month on the
 *                             outstanding balance; equal installments (EMI),
 *                             interest falls each month (monthly only)
 * - The advance (down payment) is an amount; `advanceFromPercent` converts a
 *   percentage of the cash price. Plans may set a minimum advance.
 * - Installments split the financed total evenly at the plan's rounding unit;
 *   the remainder goes to the final installment so the schedule sums exactly
 *   (no hidden residual). Charge is allocated pro rata per installment.
 * - An optional upfront fee (processing/file fee) is due with the advance and
 *   is never financed.
 * - Limits (tenures offered, minimum advance, charge cap) come from the shop's
 *   financing plan, not the browser.
 * - Due dates are calendar dates (`YYYY-MM-DD`), independent of server timezone.
 *
 * Pure module: safe to run in the browser for previews, and on the server as
 * the authoritative calculation.
 */

export const CALCULATION_VERSION = 'installments-v2';

export type Paisa = number;
export const FINANCING_METHODS = [
  'zero_charge',
  'fixed_markup',
  'installment_price',
  'percent_of_cash_price',
  'percent_of_balance',
  'flat_monthly_percent',
  'reducing_balance_monthly',
] as const;
export type FinancingMethod = (typeof FINANCING_METHODS)[number];
export type Frequency = 'monthly' | 'weekly' | 'every_14_days' | 'every_6_months';
export const FREQUENCIES: readonly Frequency[] = ['monthly', 'weekly', 'every_14_days', 'every_6_months'];

/** Months between payments for month-based frequencies (harvest = Rabi/Kharif, every 6 months). */
export const MONTHS_PER_PAYMENT: Partial<Record<Frequency, number>> = { monthly: 1, every_6_months: 6 };

/** Methods whose charge comes from `rateBasisPoints`. */
export const RATE_METHODS: readonly FinancingMethod[] =
  ['percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent', 'reducing_balance_monthly'];

/** Methods that are only defined for monthly installments. */
export const MONTHLY_ONLY_METHODS: readonly FinancingMethod[] = ['flat_monthly_percent', 'reducing_balance_monthly'];

/** Frequencies each method supports when it is not limited to monthly. */
function frequencyAllowed(method: FinancingMethod, frequency: Frequency): boolean {
  if (method === 'flat_monthly_percent') return MONTHS_PER_PAYMENT[frequency] !== undefined;
  return !MONTHLY_ONLY_METHODS.includes(method) || frequency === 'monthly';
}

/** Rounding units a plan may choose: exact paisa, Rs 1, 5, 10, 50, 100. */
export const ROUNDING_UNITS: readonly Paisa[] = [1, 100, 500, 1000, 5000, 10000];

export interface QuoteLimits {
  minInstallments: number;
  maxInstallments: number;
  /** Maximum charge as basis points of the financed balance (10000 = 100%). */
  maxChargeBasisPoints: number;
  /** Tenures the plan offers; when set, other counts are rejected. */
  allowedCounts?: readonly number[];
  /** Minimum advance as basis points of the cash price. */
  minDownPaymentBasisPoints?: number;
  /** Minimum advance as a fixed amount. */
  minDownPayment?: Paisa;
}

export const DEFAULT_LIMITS: QuoteLimits = {
  minInstallments: 1,
  maxInstallments: 60,
  maxChargeBasisPoints: 5000,
};

/** Upper bound keeps every intermediate value a safe integer. PKR 10 billion. */
export const MAX_AMOUNT_PAISA: Paisa = 1_000_000_000_000;
/** Upper bound for any rate: 1000% in basis points. */
export const MAX_RATE_BASIS_POINTS = 100_000;

export interface QuoteInput {
  cashPrice: Paisa;
  downPayment: Paisa;
  method: FinancingMethod;
  /** fixed_markup: the charge. Must be 0 or omitted for zero_charge. */
  fixedCharge?: Paisa;
  /** installment_price: total price on installments, advance included. */
  installmentPrice?: Paisa;
  /** Percent methods: rate in basis points (250 = 2.5%). */
  rateBasisPoints?: number;
  /** Processing/file fee due with the advance; not financed. */
  upfrontFee?: Paisa;
  /** Installment rounding unit in paisa (see ROUNDING_UNITS); default 1. */
  roundingUnit?: Paisa;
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
  /** Cash price minus advance. */
  principal: Paisa;
  charge: Paisa;
  /** Principal plus charge: what the installments repay. */
  financedTotal: Paisa;
  /** Advance plus financed total: the price "on installments". */
  installmentPrice: Paisa;
  upfrontFee: Paisa;
  /** Everything the customer pays: installment price plus upfront fee. */
  totalPayable: Paisa;
  /** Advance plus upfront fee, collected at signing. */
  dueAtSigning: Paisa;
  /** Charge as basis points of the cash price (for disclosure). */
  chargeBasisPointsOfCashPrice: number;
  regularInstallment: Paisa;
  finalInstallment: Paisa;
  schedule: ScheduledInstallment[];
}

export type QuoteErrorCode =
  | 'INVALID_AMOUNT'
  | 'DOWN_PAYMENT_EXCEEDS_PRICE'
  | 'DOWN_PAYMENT_BELOW_MINIMUM'
  | 'CASH_SALE'
  | 'INVALID_COUNT'
  | 'COUNT_NOT_OFFERED'
  | 'COUNT_EXCEEDS_PRINCIPAL'
  | 'CHARGE_NOT_ALLOWED'
  | 'CHARGE_REQUIRED'
  | 'CHARGE_EXCEEDS_LIMIT'
  | 'INSTALLMENT_PRICE_BELOW_CASH'
  | 'PRICE_NOT_LISTED'
  | 'INVALID_RATE'
  | 'INVALID_ROUNDING'
  | 'ROUNDING_TOO_COARSE'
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

const isRate = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= MAX_RATE_BASIS_POINTS;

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

/** Parse a percentage with at most 2 decimals (e.g. "2.5") into basis points; null if invalid. */
export function parsePercent(value: unknown): number | null {
  const text = typeof value === 'number'
    ? (Number.isFinite(value) ? String(value) : '')
    : typeof value === 'string' ? value.trim() : '';
  const match = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return basisPoints <= MAX_RATE_BASIS_POINTS ? basisPoints : null;
}

/** Format paisa as PKR, e.g. `Rs 3,333.34`. */
export function formatPkr(paisa: Paisa, locale = 'en-PK'): string {
  const sign = paisa < 0 ? '-' : '';
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100).toLocaleString(locale);
  return `${sign}Rs ${rupees}.${String(abs % 100).padStart(2, '0')}`;
}

/** Format basis points as a percentage, e.g. `2.5%`. */
export const formatPercent = (basisPoints: number): string => `${basisPoints / 100}%`;

/** Split `total` into `count` parts: equal floor parts, remainder on the last. */
export function splitEvenly(total: Paisa, count: number): Paisa[] {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? total - base * (count - 1) : base);
}

/** round-half-up(value × numerator / denominator) using exact integer arithmetic. */
export function mulDivRound(value: number, numerator: number, denominator: number): number {
  const product = BigInt(value) * BigInt(numerator);
  const d = BigInt(denominator);
  const two = BigInt(2);
  return Number((product * two + d) / (two * d));
}

const mulDivFloor = (value: number, numerator: number, denominator: number): number =>
  Number((BigInt(value) * BigInt(numerator)) / BigInt(denominator));

/** Advance stated as a percentage of the cash price, rounded half-up to `unit`. */
export function advanceFromPercent(cashPrice: Paisa, basisPoints: number, unit: Paisa = 1): Paisa {
  return mulDivRound(mulDivRound(cashPrice, basisPoints, 10_000), 1, unit) * unit;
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
      case 'every_6_months': return formatDate(addMonths(first, index * 6));
    }
  });
}

// ---------------------------------------------------------------------------
// Quote
// ---------------------------------------------------------------------------

export interface Amortization {
  amounts: Paisa[];
  /** Interest in each installment; sums to the total charge. */
  interest: Paisa[];
  charge: Paisa;
}

/**
 * Reducing-balance amortization at `rateBasisPoints` per month.
 * Regular installment = EMI = P·r(1+r)^n / ((1+r)^n − 1), computed exactly
 * with integers and rounded half-up to `unit`; each month's interest is the
 * outstanding balance × r rounded half-up to the paisa; the final installment
 * clears the balance exactly. Null when rounding would stop the balance from
 * reducing (negative amortization).
 */
export function amortize(principal: Paisa, rateBasisPoints: number, count: number, unit: Paisa = 1): Amortization | null {
  const big = BigInt;
  const base = big(10_000);
  const growth = big(10_000 + rateBasisPoints) ** big(count);
  const numerator = big(principal) * big(rateBasisPoints) * growth;
  const denominator = base * (growth - base ** big(count));
  const two = big(2);
  const regular = count === 1
    ? 0
    : Number((two * numerator + denominator * big(unit)) / (two * denominator * big(unit))) * unit;

  const amounts: Paisa[] = [];
  const interest: Paisa[] = [];
  let balance = principal;
  for (let index = 0; index < count; index++) {
    const monthInterest = mulDivRound(balance, rateBasisPoints, 10_000);
    const amount = index === count - 1 ? balance + monthInterest : regular;
    const principalPart = amount - monthInterest;
    if (principalPart <= 0 || principalPart > balance) return null;
    balance -= principalPart;
    amounts.push(amount);
    interest.push(monthInterest);
  }
  return { amounts, interest, charge: interest.reduce((sum, value) => sum + value, 0) };
}

/** Charge implied by the pricing method (inputs already validated). */
function chargeFor(input: QuoteInput, principal: Paisa): Paisa {
  const rate = input.rateBasisPoints ?? 0;
  switch (input.method) {
    case 'zero_charge': return 0;
    case 'fixed_markup': return input.fixedCharge ?? 0;
    case 'installment_price': return (input.installmentPrice ?? 0) - input.cashPrice;
    case 'percent_of_cash_price': return mulDivRound(input.cashPrice, rate, 10_000);
    case 'percent_of_balance': return mulDivRound(principal, rate, 10_000);
    case 'flat_monthly_percent':
      return mulDivRound(principal, rate * input.installmentCount * (MONTHS_PER_PAYMENT[input.frequency] ?? 1), 10_000);
    case 'reducing_balance_monthly':
      return amortize(principal, rate, input.installmentCount, input.roundingUnit ?? 1)?.charge ?? 0;
  }
}

/** Minimum advance required by the limits, in paisa. */
export function minimumAdvance(cashPrice: Paisa, limits: QuoteLimits): Paisa {
  return Math.max(
    limits.minDownPayment ?? 0,
    limits.minDownPaymentBasisPoints ? mulDivRound(cashPrice, limits.minDownPaymentBasisPoints, 10_000) : 0,
  );
}

export function validateQuoteInput(input: QuoteInput, limits: QuoteLimits = DEFAULT_LIMITS): QuoteError[] {
  const errors: QuoteError[] = [];
  const unit = input.roundingUnit ?? 1;

  if (!isAmount(input.cashPrice) || input.cashPrice === 0) errors.push({ field: 'cashPrice', code: 'INVALID_AMOUNT' });
  if (!isAmount(input.downPayment)) errors.push({ field: 'downPayment', code: 'INVALID_AMOUNT' });
  if (!isAmount(input.fixedCharge ?? 0)) errors.push({ field: 'fixedCharge', code: 'INVALID_AMOUNT' });
  if (!isAmount(input.upfrontFee ?? 0)) errors.push({ field: 'upfrontFee', code: 'INVALID_AMOUNT' });
  if (!(FINANCING_METHODS as readonly string[]).includes(input.method)) {
    errors.push({ field: 'method', code: 'INVALID_METHOD' });
  }
  if (!FREQUENCIES.includes(input.frequency) || !frequencyAllowed(input.method, input.frequency)) {
    errors.push({ field: 'frequency', code: 'INVALID_FREQUENCY' });
  }
  if (typeof input.firstDueDate !== 'string' || !parseCalendarDate(input.firstDueDate)) {
    errors.push({ field: 'firstDueDate', code: 'INVALID_DATE' });
  }
  if (!ROUNDING_UNITS.includes(unit)) errors.push({ field: 'roundingUnit', code: 'INVALID_ROUNDING' });
  if (!Number.isInteger(input.installmentCount) ||
    input.installmentCount < limits.minInstallments ||
    input.installmentCount > limits.maxInstallments) {
    errors.push({ field: 'installmentCount', code: 'INVALID_COUNT' });
  } else if (limits.allowedCounts && !limits.allowedCounts.includes(input.installmentCount)) {
    errors.push({ field: 'installmentCount', code: 'COUNT_NOT_OFFERED' });
  }
  if (input.method === 'installment_price' && !isAmount(input.installmentPrice)) {
    errors.push({
      field: 'installmentPrice',
      code: input.installmentPrice === undefined ? 'PRICE_NOT_LISTED' : 'INVALID_AMOUNT',
    });
  }
  if (RATE_METHODS.includes(input.method) && !isRate(input.rateBasisPoints)) {
    errors.push({ field: 'rateBasisPoints', code: 'INVALID_RATE' });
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
  if (input.downPayment < minimumAdvance(input.cashPrice, limits)) {
    errors.push({ field: 'downPayment', code: 'DOWN_PAYMENT_BELOW_MINIMUM' });
  }

  const charge = chargeFor(input, principal);
  if (input.method === 'zero_charge' && (input.fixedCharge ?? 0) !== 0) {
    errors.push({ field: 'fixedCharge', code: 'CHARGE_NOT_ALLOWED' });
  }
  if (input.method === 'fixed_markup' && charge === 0) {
    errors.push({ field: 'fixedCharge', code: 'CHARGE_REQUIRED' });
  }
  if (input.method === 'installment_price' && charge < 0) {
    errors.push({ field: 'installmentPrice', code: 'INSTALLMENT_PRICE_BELOW_CASH' });
  } else if (charge * 10_000 > principal * limits.maxChargeBasisPoints) {
    // charge / principal <= maxBp / 10000, in integers.
    const field: keyof QuoteInput = input.method === 'installment_price' ? 'installmentPrice'
      : input.method === 'fixed_markup' ? 'fixedCharge' : 'rateBasisPoints';
    errors.push({ field, code: 'CHARGE_EXCEEDS_LIMIT' });
  }
  if (principal < input.installmentCount) {
    errors.push({ field: 'installmentCount', code: 'COUNT_EXCEEDS_PRINCIPAL' });
  }
  return errors;
}

/**
 * Split `total` into `count` installments rounded half-up to `unit`, with the
 * remainder on the last; null when the unit is too coarse to leave a positive
 * final installment.
 */
export function splitWithRounding(total: Paisa, count: number, unit: Paisa): Paisa[] | null {
  const regular = count === 1 ? total : Math.floor((2 * total + count * unit) / (2 * count * unit)) * unit;
  const final = total - regular * (count - 1);
  if (regular <= 0 || final <= 0) return null;
  return Array.from({ length: count }, (_, index) => (index === count - 1 ? final : regular));
}

export function createQuote(input: QuoteInput, limits: QuoteLimits = DEFAULT_LIMITS): QuoteResult {
  const errors = validateQuoteInput(input, limits);
  if (errors.length) return { ok: false, errors };

  const principal = input.cashPrice - input.downPayment;
  const charge = chargeFor(input, principal);
  const financedTotal = principal + charge;
  const count = input.installmentCount;
  const upfrontFee = input.upfrontFee ?? 0;

  const amortization = input.method === 'reducing_balance_monthly'
    ? amortize(principal, input.rateBasisPoints ?? 0, count, input.roundingUnit ?? 1)
    : null;
  const amounts = amortization?.amounts ?? splitWithRounding(financedTotal, count, input.roundingUnit ?? 1);
  if (!amounts || (input.method === 'reducing_balance_monthly' && !amortization)) {
    return { ok: false, errors: [{ field: 'roundingUnit', code: 'ROUNDING_TOO_COARSE' }] };
  }

  // Reducing balance: the month's interest. Otherwise charge pro rata to each
  // amount, with the remainder on the last installment.
  const chargeParts = amortization?.interest ?? amounts.map((amount) => mulDivFloor(amount, charge, financedTotal));
  if (!amortization) {
    chargeParts[count - 1] = charge - chargeParts.slice(0, -1).reduce((sum, part) => sum + part, 0);
  }
  if (chargeParts[count - 1] > amounts[count - 1]) {
    return { ok: false, errors: [{ field: 'roundingUnit', code: 'ROUNDING_TOO_COARSE' }] };
  }

  const dates = scheduleDates(input.firstDueDate, count, input.frequency);
  let balance = financedTotal;
  const schedule = dates.map((dueDate, index) => {
    balance -= amounts[index];
    return {
      number: index + 1,
      dueDate,
      amount: amounts[index],
      principalPortion: amounts[index] - chargeParts[index],
      chargePortion: chargeParts[index],
      balanceAfter: balance,
    };
  });

  const installmentPrice = input.downPayment + financedTotal;
  return {
    ok: true,
    quote: {
      calculationVersion: CALCULATION_VERSION,
      input: Object.freeze({ ...input }),
      principal,
      charge,
      financedTotal,
      installmentPrice,
      upfrontFee,
      totalPayable: installmentPrice + upfrontFee,
      dueAtSigning: input.downPayment + upfrontFee,
      chargeBasisPointsOfCashPrice: mulDivRound(charge, 10_000, input.cashPrice),
      regularInstallment: schedule[0].amount,
      finalInstallment: schedule[count - 1].amount,
      schedule,
    },
  };
}

export interface QuoteOption {
  installmentCount: number;
  result: QuoteResult;
}

/**
 * Quote the same deal for every tenure — the "all options" table a shop shows
 * a customer. Uses `counts`, or the plan's `allowedCounts` when omitted.
 */
export function quoteOptions(
  input: Omit<QuoteInput, 'installmentCount'>,
  limits: QuoteLimits = DEFAULT_LIMITS,
  counts: readonly number[] = limits.allowedCounts ?? [],
): QuoteOption[] {
  return [...new Set(counts)].sort((a, b) => a - b).map((installmentCount) => ({
    installmentCount,
    result: createQuote({ ...input, installmentCount }, limits),
  }));
}
