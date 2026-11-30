/**
 * JazzCash Payment Callback Handler
 *
 * Verifies the provider signature and sends the browser to a status page.
 * It does not post money: posting requires a persisted payment intent, a
 * privileged reconciliation path and amount verification (roadmap F07/PAY-02),
 * none of which exist yet. Verified events are logged for manual reconciliation.
 *
 * @module app/api/payment/jazzcash/callback/route
 */

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  gatewayDisabledResponse,
  isGatewayEnabled,
  paymentStatusRedirect,
  signaturesMatch,
} from '@/lib/payments/gateways';

function expectedJazzCashSignature(params: Record<string, string>, integritySalt: string): string {
  const hashString = Object.keys(params)
    .filter(key => key !== 'pp_SecureHash')
    .sort()
    .map(key => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha256').update(hashString + integritySalt).digest('hex');
}

/**
 * POST /api/payment/jazzcash/callback
 */
export async function POST(request: NextRequest) {
  if (!isGatewayEnabled('jazzcash')) return gatewayDisabledResponse();

  const integritySalt = process.env.JAZZCASH_INTEGRITY_SALT;
  if (!integritySalt) {
    return NextResponse.json({ error: 'Configuration missing' }, { status: 500 });
  }

  let params: Record<string, string>;
  try {
    const formData = await request.formData();
    params = Object.fromEntries([...formData.entries()].map(([key, value]) => [key, value.toString()]));
  } catch {
    return NextResponse.json({ error: 'Invalid callback body' }, { status: 400 });
  }

  if (!signaturesMatch(expectedJazzCashSignature(params, integritySalt), params.pp_SecureHash)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const reference = params.pp_TxnRefNo;
  console.info('JazzCash verified callback awaiting reconciliation', {
    reference,
    responseCode: params.pp_ResponseCode,
    billReference: params.pp_BillReference,
    amountPaisa: params.pp_Amount,
  });

  // A provider "success" is shown as pending until reconciled into the ledger.
  return paymentStatusRedirect(
    request.url,
    params.pp_ResponseCode === '000' ? 'pending' : 'failed',
    reference,
  );
}
