import { describe, expect, it } from '@jest/globals';
import {
  collectionSettings, daysBetween, DEFAULT_COLLECTION_SETTINGS, karachiToday, planReminders, reminderMessage, reminderStep,
  type OpenInstallmentRow,
} from '@/lib/domain/collections';

const settings = { ...DEFAULT_COLLECTION_SETTINGS, autoLateFee: true, lateFeePercent: 5 };
const TODAY = '2027-04-10';
const row = (due: string, interval: number, overrides: Partial<OpenInstallmentRow> = {}): OpenInstallmentRow => ({
  installment_id: `i-${due}-${interval}`, shop_id: 'shop-a', due_date: due, amount_due: '212400.00', amount_paid: 0,
  late_fee: 0, payment_status: 'pending',
  contracts: {
    contract_id: 'c-1', product_name: '10 HP tubewell', payment_interval_months: interval,
    customers: { phone: '03001234567', email: 'farmer@example.com' }, guarantors: { phone: '03007654321' },
  },
  ...overrides,
});

describe('dates', () => {
  it('uses Pakistan time and calendar days', () => {
    expect(karachiToday(new Date('2027-04-09T20:30:00Z'))).toBe('2027-04-10'); // 01:30 in Karachi
    expect(daysBetween('2027-04-10', '2027-05-10')).toBe(30);
    expect(daysBetween('2027-04-10', '2027-04-03')).toBe(-7);
  });
});

describe('reminder timing', () => {
  it('reminds harvest customers 30, 7 and 1 days ahead; monthly 3 and 1', () => {
    expect(reminderStep(row('2027-05-10', 6), 6, TODAY, settings)).toEqual({ stage: 'upcoming', days: 30, harvest: true });
    expect(reminderStep(row('2027-04-17', 6), 6, TODAY, settings)?.days).toBe(7);
    expect(reminderStep(row('2027-04-11', 6), 6, TODAY, settings)?.stage).toBe('due_tomorrow');
    expect(reminderStep(row('2027-04-13', 6), 6, TODAY, settings)).toBeNull(); // 3 days: monthly only
    expect(reminderStep(row('2027-04-13', 1), 1, TODAY, settings)?.stage).toBe('upcoming');
    expect(reminderStep(row('2027-05-10', 1), 1, TODAY, settings)).toBeNull();
  });

  it('follows up overdue installments on the configured days only', () => {
    expect(reminderStep(row('2027-04-03', 6, { payment_status: 'overdue' }), 6, TODAY, settings))
      .toEqual({ stage: 'overdue', days: 7, harvest: true });
    expect(reminderStep(row('2027-04-05', 6, { payment_status: 'overdue' }), 6, TODAY, settings)).toBeNull();
    expect(reminderStep(row('2027-04-09', 1, { payment_status: 'overdue' }), 1, TODAY, settings)?.days).toBe(1);
    expect(reminderStep(row('2027-04-03', 6, { payment_status: 'paid' }), 6, TODAY, settings)).toBeNull();
  });
});

describe('messages', () => {
  const context = { owed: 21_240_000, dueDate: '2027-05-10', productName: '10 HP tubewell' };

  it('asks farmers to plan the crop sale and explains the late fee', () => {
    expect(reminderMessage({ stage: 'upcoming', days: 30, harvest: true }, context, settings))
      .toBe('Reminder: your harvest installment of Rs 212,400.00 for 10 HP tubewell is due on 2027-05-10 (in 30 days). Please plan your crop sale.');
    expect(reminderMessage({ stage: 'due_tomorrow', days: 1, harvest: true }, context, settings))
      .toMatch(/A late fee of 5% applies 15 day\(s\) after the due date\.$/);
    expect(reminderMessage({ stage: 'overdue', days: 7, harvest: true }, context, settings))
      .toMatch(/7 day\(s\) overdue\. Pay within 8 day\(s\) to avoid a 5% late fee\.$/);
  });

  it('drops the fee note once the grace has passed or when fees are off', () => {
    expect(reminderMessage({ stage: 'overdue', days: 7, harvest: false }, context, settings))
      .toMatch(/Please pay as soon as possible\.$/);
    expect(reminderMessage({ stage: 'due_tomorrow', days: 1, harvest: false }, context, DEFAULT_COLLECTION_SETTINGS))
      .not.toMatch(/late fee/);
  });
});

describe('planning', () => {
  it('picks channels per stage, includes late fees and part payments, and escalates to guarantors only when overdue', () => {
    const planned = planReminders([
      row('2027-05-10', 6),
      row('2027-04-11', 6),
      row('2027-04-03', 6, { payment_status: 'overdue', late_fee: '0', amount_paid: '12400.00' }),
      row('2027-03-27', 1, { payment_status: 'overdue', late_fee: '291.65', amount_due: '5833.00' }),
      row('2027-04-03', 6, { payment_status: 'overdue', amount_paid: '212400.00' }), // nothing left to pay
    ], settings, TODAY);
    expect(planned.map((p) => `${p.reminder_type}:${p.recipient_type}`)).toEqual([
      'sms:customer', 'whatsapp:customer', 'email:customer', 'sms:customer', 'sms:guarantor', 'sms:customer', 'sms:guarantor',
    ]);
    expect(planned[3].message).toContain('Rs 200,000.00');
    expect(planned[5].message).toContain('Rs 6,124.65'); // installment + late fee
  });

  it('falls back to defaults for older settings rows', () => {
    expect(collectionSettings({ reminder_days_before: 5, auto_late_fee: true, late_fee_percentage: '5.00' }))
      .toMatchObject({ reminderDaysBefore: 5, harvestReminderDaysBefore: [30, 7, 1], harvestGraceDays: 15, lateFeePercent: 5 });
    expect(collectionSettings(null)).toBe(DEFAULT_COLLECTION_SETTINGS);
  });
});
