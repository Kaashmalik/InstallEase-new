/**
 * Raast Payment API Route
 * 
 * Handles Raast payment initiation via bank partner API.
 * 
 * @module app/api/payment/raast/route
 */

import { NextRequest, NextResponse } from 'next/server';
import axios from 'axios';
import { createServerClient } from '@/lib/supabase/server';
import { gatewayDisabledResponse, isContractId, isGatewayEnabled, toPaisa } from '@/lib/payments/gateways';

/**
 * POST /api/payment/raast
 * Initiate Raast payment
 */
export async function POST(request: NextRequest) {
  // Disabled until a real partner-bank agreement and API spec exist (roadmap F08).
  if (!isGatewayEnabled('raast')) return gatewayDisabledResponse();
  try {
    const body = await request.json();
    const { contractId, amount, raastId } = body ?? {};
    const paisa = toPaisa(amount);

    if (!isContractId(contractId) || paisa === null || typeof raastId !== 'string' || !raastId.trim()) {
      return NextResponse.json(
        { error: 'Missing required parameters (contractId, amount, raastId)' },
        { status: 400 }
      );
    }

    const supabase = await createServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get contract details
    const { data: contract, error: contractError } = await supabase
      .from('contracts')
      .select('*, customers(*)')
      .eq('contract_id', contractId)
      .single();

    if (contractError || !contract) {
      return NextResponse.json(
        { error: 'Contract not found' },
        { status: 404 }
      );
    }

    const apiKey = process.env.RAAST_API_KEY;
    const apiSecret = process.env.RAAST_API_SECRET;
    const raastApiUrl = process.env.RAAST_API_URL;

    if (!apiKey || !apiSecret || !raastApiUrl) {
      return NextResponse.json(
        { error: 'Raast configuration missing' },
        { status: 500 }
      );
    }

    // Generate transaction reference
    const transactionRef = `RAAST-${contractId.substring(0, 8)}-${Date.now()}`;

    // Prepare Raast payment request (ISO 20022 format)
    const paymentRequest = {
      msgId: transactionRef,
      creDtTm: new Date().toISOString(),
      instgAgt: {
        finInstnId: {
          bicfi: 'RASTPKKA', // Example BIC
        },
      },
      instrId: transactionRef,
      endToEndId: transactionRef,
      amt: {
        instdAmt: {
          value: (paisa / 100).toFixed(2),
          ccy: 'PKR',
        },
      },
      cdtr: {
        nm: contract.customers?.full_name || 'Customer',
        id: {
          prvtId: {
            othr: {
              id: raastId,
              schmeNm: {
                prtry: 'RAST',
              },
            },
          },
        },
      },
      rmtInf: {
        ustrd: `Installment payment for ${contract.product_name}`,
      },
    };

    try {
      // Call Raast API (example - adjust based on actual bank partner API)
      const response = await axios.post(raastApiUrl, paymentRequest, {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'X-API-Secret': apiSecret,
          'Content-Type': 'application/json',
        },
      });

      // Initiation is not settlement: nothing is posted to `payments` until a
      // verified partner confirmation is reconciled.

      return NextResponse.json({
        success: true,
        transactionRef,
        paymentStatus: response.data.status,
        message: 'Raast payment initiated; awaiting bank confirmation',
      });
    } catch (error: unknown) {
      console.error('Raast API error:', error);
      return NextResponse.json(
        {
          error: 'Failed to initiate Raast payment',
        },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error('Raast payment error:', error);
    return NextResponse.json(
      { error: 'Failed to process payment request' },
      { status: 500 }
    );
  }
}

