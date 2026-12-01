/**
 * Outstanding-balance derivation (roadmap §6.2; Phase 1 "Partial payments").
 *
 * A partial receipt must reduce the true outstanding amount: summing full
 * `amount_due` after a partial payment overstates what the customer owes.
 *
 * - Works in integer paisa; database DECIMAL(12,2) values arrive as numbers or
 *   strings and are converted once.
 * - Overpayment never produces a negative balance (credit/refund handling is a
 *   separate, approval-gated policy — FIN-05/FIN-07).
 * - `amount_paid` is optional so older schemas without the column still read
 *   correctly (treated as nothing paid).
 *
 * Display aid only: the authoritative balance belongs to a server-side
 * allocation ledger (PAY-01), which this does not replace.
 */
import type { Paisa } from './installments';

export type InstallmentStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'waived';

/** Statuses that can still carry an amount owed. */
export const OPEN_STATUSES: readonly InstallmentStatus[] = ['pending', 'partial', 'overdue'];

export type DbMoney = number | string | null | undefined;

export interface InstallmentBalanceInput {
  payment_status: InstallmentStatus | string;
  amount_due: DbMoney;
  late_fee?: DbMoney;
  amount_paid?: DbMoney;
}

export interface BalanceSummary {
  /** Everything still owed on open installments. */
  total: Paisa;
  /** Portion owed on overdue installments. */
  overdue: Paisa;
  /** Portion owed on installments not yet overdue (pending or partially paid). */
  current: Paisa;
}

/** Convert a 2-decimal database money value to paisa; invalid → RangeError. */
export function dbMoneyToPaisa(value: DbMoney): Paisa {
  if (value === null || value === undefined || value === '') return 0;
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount)) throw new RangeError(`Invalid money value: ${String(value)}`);
  return Math.round(amount * 100);
}

export const isOpenInstallment = (status: string): boolean =>
  (OPEN_STATUSES as readonly string[]).includes(status);

/** Amount still owed on one installment, in paisa (never negative). */
export function installmentOutstanding(installment: InstallmentBalanceInput): Paisa {
  if (!isOpenInstallment(installment.payment_status)) return 0;
  const owed = dbMoneyToPaisa(installment.amount_due) + dbMoneyToPaisa(installment.late_fee);
  return Math.max(0, owed - dbMoneyToPaisa(installment.amount_paid));
}

export function summarizeBalances(installments: readonly InstallmentBalanceInput[]): BalanceSummary {
  return installments.reduce<BalanceSummary>((summary, installment) => {
    const owed = installmentOutstanding(installment);
    summary.total += owed;
    if (installment.payment_status === 'overdue') summary.overdue += owed;
    else summary.current += owed;
    return summary;
  }, { total: 0, overdue: 0, current: 0 });
}

/** Paisa → rupees for existing PKR displays that format with toLocaleString. */
export const paisaToRupees = (paisa: Paisa): number => paisa / 100;
