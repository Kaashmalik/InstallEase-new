/**
 * EasyPaisa Payment Callback Handler
 *
 * Verifies the provider signature and sends the browser to a status page.
 * It does not post money until payment intents and reconciliation exist
 * (roadmap F07/PAY-02). Verified events are logged for manual reconciliation.
 *
 * @module app/api/payment/easypaisa/callback/route
 */

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  gatewayDisabledResponse,
  isGatewayEnabled,
  paymentStatusRedirect,
  signaturesMatch,
} from '@/lib/payments/gateways';

function expectedEasyPaisaSignature(params: Record<string, string>, hashKey: string): string {
  const hashString = Object.keys(params)
    .filter(key => key !== 'hashRequest')
    .sort()
    .map(key => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHmac('sha256', hashKey).update(hashString).digest('hex');
}

export async function POST(request: NextRequest) {
  if (!isGatewayEnabled('easypaisa')) return gatewayDisabledResponse();

  const hashKey = process.env.EASYPAISA_HASH_KEY;
  if (!hashKey) {
    return NextResponse.json({ error: 'Configuration missing' }, { status: 500 });
  }

  let params: Record<string, string>;
  try {
    const formData = await request.formData();
    params = Object.fromEntries([...formData.entries()].map(([key, value]) => [key, value.toString()]));
  } catch {
    return NextResponse.json({ error: 'Invalid callback body' }, { status: 400 });
  }

  if (!signaturesMatch(expectedEasyPaisaSignature(params, hashKey), params.hashRequest)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const reference = params.orderId;
  console.info('EasyPaisa verified callback awaiting reconciliation', {
    reference,
    status: params.transactionStatus,
    amount: params.transactionAmount,
  });

  return paymentStatusRedirect(
    request.url,
    params.transactionStatus === 'Success' ? 'pending' : 'failed',
    reference,
  );
}
