/**
 * Collections: when to remind, on which channel, and what to say, for monthly
 * and harvest (every 6 months) contracts. Late fees themselves are applied by
 * the database (`apply_late_fees`); this module only explains them.
 * Mirrors `20261202190000_harvest_collections.sql`.
 */

import { dbMoneyToPaisa, type DbMoney } from './balances';
import { formatPkr } from './installments';

export interface CollectionSettings {
  /** Monthly: reminder this many days before the due date (plus the day before). */
  reminderDaysBefore: number;
  /** Monthly: follow-ups this many days after the due date. */
  reminderDaysAfter: number[];
  lateFeeGraceDays: number;
  harvestReminderDaysBefore: number[];
  harvestReminderDaysAfter: number[];
  harvestGraceDays: number;
  autoLateFee: boolean;
  /** Percent of the installment, e.g. 5 */
  lateFeePercent: number;
}

export const DEFAULT_COLLECTION_SETTINGS: CollectionSettings = {
  reminderDaysBefore: 3,
  reminderDaysAfter: [1, 3, 7, 14],
  lateFeeGraceDays: 3,
  harvestReminderDaysBefore: [30, 7, 1],
  harvestReminderDaysAfter: [7, 15, 30],
  harvestGraceDays: 15,
  autoLateFee: false,
  lateFeePercent: 0,
};

export interface NotificationSettingsRow {
  reminder_days_before?: number | null;
  reminder_days_after?: number[] | null;
  late_fee_grace_days?: number | null;
  harvest_reminder_days_before?: number[] | null;
  harvest_reminder_days_after?: number[] | null;
  harvest_grace_days?: number | null;
  auto_late_fee?: boolean | null;
  late_fee_percentage?: number | string | null;
}

/** Settings from the shop's row; missing columns (older database) fall back to the defaults. */
export function collectionSettings(row: NotificationSettingsRow | null | undefined): CollectionSettings {
  const d = DEFAULT_COLLECTION_SETTINGS;
  if (!row) return d;
  return {
    reminderDaysBefore: row.reminder_days_before ?? d.reminderDaysBefore,
    reminderDaysAfter: row.reminder_days_after ?? d.reminderDaysAfter,
    lateFeeGraceDays: row.late_fee_grace_days ?? d.lateFeeGraceDays,
    harvestReminderDaysBefore: row.harvest_reminder_days_before ?? d.harvestReminderDaysBefore,
    harvestReminderDaysAfter: row.harvest_reminder_days_after ?? d.harvestReminderDaysAfter,
    harvestGraceDays: row.harvest_grace_days ?? d.harvestGraceDays,
    autoLateFee: row.auto_late_fee ?? d.autoLateFee,
    lateFeePercent: Number(row.late_fee_percentage ?? d.lateFeePercent),
  };
}

/** Today's date in Pakistan (`YYYY-MM-DD`), whatever the server's timezone. */
export const karachiToday = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export type ReminderStage = 'upcoming' | 'due_tomorrow' | 'overdue';
export type Channel = 'sms' | 'whatsapp' | 'email';

export interface ReminderStep {
  stage: ReminderStage;
  /** Days until due (upcoming) or days overdue. */
  days: number;
  harvest: boolean;
}

const OPEN = ['pending', 'partial', 'overdue'];

/** Today's reminder for an installment, or null when none is scheduled today. */
export function reminderStep(
  installment: { due_date: string; payment_status: string },
  intervalMonths: number | null | undefined,
  today: string,
  settings: CollectionSettings,
): ReminderStep | null {
  if (!OPEN.includes(installment.payment_status)) return null;
  const harvest = intervalMonths === 6;
  const until = daysBetween(today, installment.due_date);
  const before = harvest ? settings.harvestReminderDaysBefore : [settings.reminderDaysBefore, 1];
  const after = harvest ? settings.harvestReminderDaysAfter : settings.reminderDaysAfter;
  if (until > 0 && before.includes(until)) return { stage: until === 1 ? 'due_tomorrow' : 'upcoming', days: until, harvest };
  if (until < 0 && after.includes(-until)) return { stage: 'overdue', days: -until, harvest };
  return null;
}

export interface ReminderContext {
  /** Still owed on the installment, paisa (late fee included). */
  owed: number;
  dueDate: string;
  productName: string;
}

export function reminderMessage(step: ReminderStep, context: ReminderContext, settings: CollectionSettings): string {
  const amount = formatPkr(context.owed);
  const kind = step.harvest ? 'harvest installment' : 'installment';
  const grace = step.harvest ? settings.harvestGraceDays : settings.lateFeeGraceDays;
  const feeRule = settings.autoLateFee && settings.lateFeePercent > 0
    ? ` A late fee of ${settings.lateFeePercent}% applies ${grace} day(s) after the due date.`
    : '';
  switch (step.stage) {
    case 'upcoming':
      return step.harvest
        ? `Reminder: your harvest installment of ${amount} for ${context.productName} is due on ${context.dueDate} (in ${step.days} days). Please plan your crop sale.`
        : `Reminder: your installment of ${amount} for ${context.productName} is due on ${context.dueDate}.`;
    case 'due_tomorrow':
      return `Final reminder: your ${kind} of ${amount} for ${context.productName} is due tomorrow (${context.dueDate}).${feeRule}`;
    case 'overdue': {
      const left = grace - step.days;
      const fee = settings.autoLateFee && settings.lateFeePercent > 0 && left > 0
        ? ` Pay within ${left} day(s) to avoid a ${settings.lateFeePercent}% late fee.`
        : ' Please pay as soon as possible.';
      return `Your ${kind} of ${amount} for ${context.productName} is ${step.days} day(s) overdue.${fee}`;
    }
  }
}

export interface OpenInstallmentRow {
  installment_id: string;
  shop_id: string;
  due_date: string;
  amount_due: DbMoney;
  amount_paid?: DbMoney;
  late_fee?: DbMoney;
  payment_status: string;
  contracts: {
    contract_id: string;
    product_name: string | null;
    payment_interval_months?: number | null;
    customers: { phone: string | null; email: string | null } | null;
    guarantors?: { phone: string | null } | null;
  } | null;
}

export interface PlannedReminder {
  installment_id: string;
  contract_id: string;
  shop_id: string;
  reminder_type: Channel;
  recipient_type: 'customer' | 'guarantor';
  to: string;
  message: string;
}

/**
 * Today's reminders. Customers: SMS for early reminders and follow-ups,
 * WhatsApp and email the day before. Guarantors: SMS once an installment is
 * overdue (escalation), not before.
 */
export function planReminders(rows: OpenInstallmentRow[], settings: CollectionSettings, today: string): PlannedReminder[] {
  const planned: PlannedReminder[] = [];
  for (const row of rows) {
    const contract = row.contracts;
    if (!contract) continue;
    const step = reminderStep(row, contract.payment_interval_months, today, settings);
    if (!step) continue;
    const owed = dbMoneyToPaisa(row.amount_due) + dbMoneyToPaisa(row.late_fee) - dbMoneyToPaisa(row.amount_paid);
    if (owed <= 0) continue;
    const message = reminderMessage(step, { owed, dueDate: row.due_date, productName: contract.product_name ?? 'your purchase' }, settings);
    const base = { installment_id: row.installment_id, contract_id: contract.contract_id, shop_id: row.shop_id };
    const customer = contract.customers;
    if (step.stage === 'due_tomorrow') {
      if (customer?.phone) planned.push({ ...base, reminder_type: 'whatsapp', recipient_type: 'customer', to: customer.phone, message });
      if (customer?.email) planned.push({ ...base, reminder_type: 'email', recipient_type: 'customer', to: customer.email, message });
    } else if (customer?.phone) {
      planned.push({ ...base, reminder_type: 'sms', recipient_type: 'customer', to: customer.phone, message });
    }
    if (step.stage === 'overdue' && contract.guarantors?.phone) {
      planned.push({
        ...base, reminder_type: 'sms', recipient_type: 'guarantor', to: contract.guarantors.phone,
        message: `As guarantor: an installment of ${formatPkr(owed)} for ${contract.product_name ?? 'a purchase'} you guaranteed is ${step.days} day(s) overdue.`,
      });
    }
  }
  return planned;
}
