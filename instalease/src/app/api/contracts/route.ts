/**
 * POST /api/contracts — create a pending installment application.
 *
 * Body: `{ applicationKey, customerId, guarantorIds, planId, productId,
 *          advance: { mode, value }, months, firstDueDate }`.
 *
 * The server quotes the deal from the shop's plan, product and price list
 * (installments-v2) and passes the result to `create_contract_application`,
 * which re-verifies every term in the database under the caller's session and
 * is idempotent per `applicationKey` (a retried submit returns the same
 * application). Approval is a separate, gated step.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/server';
import { priceListLookup, quotePlanDeal } from '@/lib/domain/financing-plans';
import { dbMoneyToPaisa } from '@/lib/domain/balances';
import { loadPlanContext, parseAdvance, planDealSchema, readJson, requireStaff } from '@/lib/server/financing';

const applicationSchema = planDealSchema.extend({
  applicationKey: z.string().uuid(),
  customerId: z.string().uuid(),
  guarantorIds: z.array(z.string().uuid()).max(3).default([]),
  months: z.number().int().min(1).max(60),
});

/** Database refusals → HTTP status; messages are safe, written in the function. */
const STATUS_BY_SQLSTATE: Record<string, number> = { '42501': 403, '22023': 422, '23514': 422, '23505': 409 };

export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const staff = await requireStaff(supabase);
  if (!staff.ok) return NextResponse.json({ error: staff.error }, { status: staff.status });

  const parsed = applicationSchema.safeParse(await readJson(request));
  const advance = parsed.success ? parseAdvance(parsed.data.advance) : null;
  if (!parsed.success || !advance) {
    return NextResponse.json({ error: 'Invalid application' }, { status: 400 });
  }
  const body = parsed.data;

  const context = await loadPlanContext(supabase, body.planId, body.productId);
  if (!context) return NextResponse.json({ error: 'Plan or product not available' }, { status: 404 });

  const result = quotePlanDeal(context.plan, {
    cashPrice: dbMoneyToPaisa(context.product.cash_price),
    advance,
    months: body.months,
    firstDueDate: body.firstDueDate,
    installmentPrice: priceListLookup(context.prices, context.product.product_id, body.months),
  });
  if (!result.ok) return NextResponse.json({ errors: result.errors }, { status: 422 });

  const { quote } = result;
  if (body.guarantorIds.length < context.plan.guarantors_required) {
    return NextResponse.json(
      { error: `This plan requires ${context.plan.guarantors_required} guarantor(s)` },
      { status: 422 },
    );
  }

  const { data: contractId, error } = await supabase.rpc('create_contract_application', {
    p_application: {
      application_key: body.applicationKey,
      customer_id: body.customerId,
      guarantor_ids: body.guarantorIds,
      product_id: context.product.product_id,
      plan_id: context.plan.plan_id,
      plan_version: context.plan.version,
      cash_price: quote.input.cashPrice,
      down_payment: quote.input.downPayment,
      months: body.months,
      first_due_date: body.firstDueDate,
      charge: quote.charge,
      upfront_fee: quote.upfrontFee,
      regular_installment: quote.regularInstallment,
      final_installment: quote.finalInstallment,
      calculation_version: quote.calculationVersion,
      snapshot: { quote, plan: context.plan, product: context.product },
    },
  });

  if (error) {
    const status = STATUS_BY_SQLSTATE[error.code ?? ''] ?? 500;
    if (status === 500) console.error('create_contract_application failed', error.code);
    return NextResponse.json({ error: status === 500 ? 'Could not create the application' : error.message }, { status });
  }
  return NextResponse.json({ contractId, quote }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
