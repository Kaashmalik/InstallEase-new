import crypto from 'crypto';
import { NextResponse } from 'next/server';

export type PaymentGateway = 'jazzcash' | 'easypaisa' | 'raast';

/**
 * Digital gateways stay disabled until each passes its partner/reconciliation
 * gate (MASTER_ROADMAP_2026.md §6.3). Server-only, comma-separated allowlist.
 */
export function isGatewayEnabled(gateway: PaymentGateway): boolean {
  return (process.env.PAYMENT_GATEWAYS_ENABLED ?? '')
    .split(',')
    .map(value => value.trim().toLowerCase())
    .includes(gateway);
}

export function gatewayDisabledResponse(): NextResponse {
  return NextResponse.json({ error: 'This payment channel is not enabled' }, { status: 503 });
}

/** Constant-time comparison of hex signatures. */
export function signaturesMatch(expected: string, received: string | undefined): boolean {
  if (!received || !/^[0-9a-f]+$/i.test(received) || received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received.toLowerCase(), 'hex'));
}

/** Parse a positive PKR amount with at most two decimals into paisa. */
export function toPaisa(amount: unknown): number | null {
  const text = typeof amount === 'number' ? String(amount) : typeof amount === 'string' ? amount.trim() : '';
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const paisa = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paisa > 0 ? paisa : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isContractId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Browser landing pages only; a redirect is never evidence of payment. */
export function paymentStatusRedirect(
  requestUrl: string,
  status: 'pending' | 'failed',
  reference?: string,
): NextResponse {
  const url = new URL(`/payment-status/${status}`, requestUrl);
  if (reference && /^[\w-]{1,64}$/.test(reference)) url.searchParams.set('ref', reference);
  return NextResponse.redirect(url, 303);
}
