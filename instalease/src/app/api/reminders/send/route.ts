/**
 * Automated Reminders API Route
 * 
 * Marks overdue installments and applies late fees (`apply_late_fees`), then
 * sends today's reminders via SMS, WhatsApp and email. Timing follows the
 * shop's settings: monthly contracts a few days before, harvest contracts
 * 30/7/1 days before by default (see `lib/domain/collections`).
 * 
 * @module app/api/reminders/send/route
 */

import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import twilio from 'twilio';
import nodemailer from 'nodemailer';
import {
  collectionSettings,
  karachiToday,
  planReminders,
  type NotificationSettingsRow,
  type OpenInstallmentRow,
} from '@/lib/domain/collections';

/** `YYYY-MM-DD` shifted by whole days. */
const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Send SMS via Twilio
 */
async function sendSMS(phone: string, message: string): Promise<boolean> {
  try {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const fromNumber = process.env.TWILIO_PHONE_NUMBER;

    if (!accountSid || !authToken || !fromNumber) {
      console.error('Twilio configuration missing');
      return false;
    }

    const client = twilio(accountSid, authToken);

    await client.messages.create({
      body: message,
      from: fromNumber,
      to: phone,
    });

    return true;
  } catch (error) {
    console.error('SMS sending error:', error);
    return false;
  }
}

/**
 * Send WhatsApp via Twilio
 */
async function sendWhatsApp(phone: string, message: string): Promise<boolean> {
  try {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const whatsappFrom = `whatsapp:${process.env.TWILIO_PHONE_NUMBER}`;

    if (!accountSid || !authToken || !whatsappFrom) {
      console.error('Twilio WhatsApp configuration missing');
      return false;
    }

    const client = twilio(accountSid, authToken);

    await client.messages.create({
      body: message,
      from: whatsappFrom,
      to: `whatsapp:${phone}`,
    });

    return true;
  } catch (error) {
    console.error('WhatsApp sending error:', error);
    return false;
  }
}

/**
 * Send Email via Nodemailer
 */
async function sendEmail(to: string, subject: string, message: string): Promise<boolean> {
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to,
      subject,
      text: message,
      html: `<p>${message.replace(/\n/g, '<br>')}</p>`,
    });

    return true;
  } catch (error) {
    console.error('Email sending error:', error);
    return false;
  }
}

/**
 * POST /api/reminders/send
 * Send reminders for due installments
 */
export async function POST() {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('role, shop_id, is_active')
      .eq('user_id', user.id)
      .maybeSingle();
    if (profileError) {
      return NextResponse.json({ error: 'Unable to verify access' }, { status: 503 });
    }
    if (!profile?.is_active || !profile.shop_id || !['shop_owner', 'admin', 'credit_manager'].includes(profile.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    // Mark overdue installments and apply late fees (database rules, idempotent).
    const { data: feeRun, error: feeError } = await supabase.rpc('apply_late_fees', { p_shop_id: profile.shop_id });
    if (feeError) console.error('Late fee run failed:', feeError.message);
    const lateFees = Array.isArray(feeRun) ? feeRun[0] ?? null : feeRun ?? null;

    const { data: settingsRow } = await supabase
      .from('notification_settings')
      .select('reminder_days_before, reminder_days_after, late_fee_grace_days, harvest_reminder_days_before, harvest_reminder_days_after, harvest_grace_days, auto_late_fee, late_fee_percentage')
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    const settings = collectionSettings(settingsRow as NotificationSettingsRow | null);

    // Harvest reminders start up to 90 days ahead; follow-ups run up to 120 days late.
    const today = karachiToday();
    const { data: rows, error: rowsError } = await supabase
      .from('installments')
      .select(`
        installment_id, shop_id, due_date, amount_due, amount_paid, late_fee, payment_status,
        contracts!inner(
          contract_id, product_name, payment_interval_months,
          customers!inner(phone, email),
          guarantors(phone)
        )
      `)
      .eq('shop_id', profile.shop_id)
      .in('payment_status', ['pending', 'partial', 'overdue'])
      .gte('due_date', shiftDate(today, -120))
      .lte('due_date', shiftDate(today, 90));
    if (rowsError) {
      return NextResponse.json({ error: 'Failed to fetch installments' }, { status: 500 });
    }

    const planned = planReminders((rows ?? []) as unknown as OpenInstallmentRow[], settings, today);
    const reminders = [];
    for (const { to, ...reminder } of planned) {
      const sent = reminder.reminder_type === 'sms' ? await sendSMS(to, reminder.message)
        : reminder.reminder_type === 'whatsapp' ? await sendWhatsApp(to, reminder.message)
          : await sendEmail(to, 'Installment Payment Reminder', reminder.message);
      reminders.push({ ...reminder, delivery_status: sent ? 'sent' : 'failed' });
    }

    // Log all reminders
    if (reminders.length > 0) {
      await supabase.from('reminders_log').insert(reminders);
    }

    return NextResponse.json({
      success: true,
      remindersSent: reminders.length,
      lateFees,
      details: reminders,
    });
  } catch (error) {
    console.error('Reminder sending error:', error);
    return NextResponse.json(
      { error: 'Failed to send reminders' },
      { status: 500 }
    );
  }
}

