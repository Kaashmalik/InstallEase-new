/** @jest-environment node */
import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { isGatewayEnabled, signaturesMatch, toPaisa } from '@/lib/payments/gateways';
import { POST as jazzcashInit } from '@/app/api/payment/jazzcash/route';
import { POST as jazzcashCallback } from '@/app/api/payment/jazzcash/callback/route';
import { POST as easypaisaCallback } from '@/app/api/payment/easypaisa/callback/route';
import { POST as raastInit } from '@/app/api/payment/raast/route';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/server', () => ({ createServerClient: jest.fn() }));

const CONTRACT = '11111111-2222-4333-8444-555555555555';
const insert = jest.fn();
const single = jest.fn(async () => ({
  data: { contract_id: CONTRACT, shop_id: 'shop-a', product_name: 'Phone', customers: { full_name: 'A' } },
  error: null,
}));
const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), single, insert };
const from = jest.fn(() => query);
const env = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createServerClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from,
  } as unknown as Awaited<ReturnType<typeof createServerClient>>);
});
afterEach(() => { process.env = { ...env }; });

const json = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) });
const form = (path: string, fields: Record<string, string>) => {
  const body = new FormData();
  Object.entries(fields).forEach(([key, value]) => body.set(key, value));
  return new NextRequest(`http://localhost${path}`, { method: 'POST', body });
};

describe('gateway helpers', () => {
  it('parses exact paisa and rejects unsafe amounts', () => {
    expect(toPaisa('7500')).toBe(750000);
    expect(toPaisa('3333.3')).toBe(333330);
    expect(toPaisa(0.1)).toBe(10);
    for (const bad of ['0', '-1', '1e3', '1.234', 'abc', NaN, null, '']) expect(toPaisa(bad)).toBeNull();
  });

  it('is disabled unless explicitly allowlisted', () => {
    delete process.env.PAYMENT_GATEWAYS_ENABLED;
    expect(isGatewayEnabled('jazzcash')).toBe(false);
    process.env.PAYMENT_GATEWAYS_ENABLED = ' EasyPaisa ';
    expect(isGatewayEnabled('easypaisa')).toBe(true);
    expect(isGatewayEnabled('jazzcash')).toBe(false);
  });

  it('compares signatures safely', () => {
    expect(signaturesMatch('abcd', 'ABCD')).toBe(true);
    expect(signaturesMatch('abcd', 'abce')).toBe(false);
    expect(signaturesMatch('abcd', 'abc')).toBe(false);
    expect(signaturesMatch('abcd', undefined)).toBe(false);
  });
});

describe('disabled gateways', () => {
  it('refuse initiation and callbacks without touching the database', async () => {
    delete process.env.PAYMENT_GATEWAYS_ENABLED;
    const responses = await Promise.all([
      jazzcashInit(json('/api/payment/jazzcash', { contractId: CONTRACT, amount: '100' })),
      raastInit(json('/api/payment/raast', { contractId: CONTRACT, amount: '100', raastId: 'x' })),
      jazzcashCallback(form('/api/payment/jazzcash/callback', { pp_ResponseCode: '000' })),
      easypaisaCallback(form('/api/payment/easypaisa/callback', { transactionStatus: 'Success' })),
    ]);
    expect(responses.map(response => response.status)).toEqual([503, 503, 503, 503]);
    expect(createServerClient).not.toHaveBeenCalled();
  });
});

describe('enabled gateways', () => {
  beforeEach(() => {
    process.env.PAYMENT_GATEWAYS_ENABLED = 'jazzcash,easypaisa';
    process.env.JAZZCASH_MERCHANT_ID = 'MC1';
    process.env.JAZZCASH_PASSWORD = 'merchant-secret';
    process.env.JAZZCASH_INTEGRITY_SALT = 'salt';
    process.env.EASYPAISA_HASH_KEY = 'key';
  });

  it('never returns the merchant password or a client-chosen return URL', async () => {
    const response = await jazzcashInit(json('/api/payment/jazzcash', {
      contractId: CONTRACT, amount: '7500.50', returnUrl: 'https://evil.example/steal',
    }));
    const body = await response.json() as { params: Record<string, string> };
    expect(response.status).toBe(200);
    expect(JSON.stringify(body)).not.toContain('merchant-secret');
    expect(body.params.pp_Password).toBeUndefined();
    expect(body.params.pp_Amount).toBe('750050');
    expect(body.params.pp_ReturnURL).toBe('http://localhost/api/payment/jazzcash/callback');
  });

  it('rejects malformed contract IDs and amounts', async () => {
    const response = await jazzcashInit(json('/api/payment/jazzcash', { contractId: 'abc', amount: '1e9' }));
    expect(response.status).toBe(400);
  });

  it('rejects forged callbacks', async () => {
    const response = await jazzcashCallback(form('/api/payment/jazzcash/callback', {
      pp_ResponseCode: '000', pp_TxnRefNo: 'T1', pp_SecureHash: 'deadbeef',
    }));
    expect(response.status).toBe(401);
  });

  it('shows a verified success as pending and posts no payment', async () => {
    const fields: Record<string, string> = { orderId: 'EP-1', transactionStatus: 'Success', transactionAmount: '100' };
    const hashString = Object.keys(fields).sort().map(key => `${key}=${fields[key]}`).join('&');
    fields.hashRequest = crypto.createHmac('sha256', 'key').update(hashString).digest('hex');
    const response = await easypaisaCallback(form('/api/payment/easypaisa/callback', fields));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('http://localhost/payment-status/pending?ref=EP-1');
    expect(insert).not.toHaveBeenCalled();
  });
});
