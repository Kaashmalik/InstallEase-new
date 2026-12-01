/**
 * POST /api/contracts — create a pending installment application.
 *
 * Body: `{ applicationKey, customerId, guarantorIds, planId, productId,
 *          advance: { mode, value }, months, firstDueDate,
 *          verification: { documentsCollected, postDatedCheques } }`.
 *
 * The server quotes the deal from the shop's plan, product and price list
 * (installments-v2, product one-time charges included) and passes the result
 * to `create_contract_application`, which re-verifies every term and the
 * verification checklist in the database under the caller's session, and is
 * idempotent per `applicationKey`. Approval is a separate, gated step.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/supabase/server';
import {
  canCreateApplication,
  PARTNER_BANK_NOTICE,
  planProductIssues,
  postDatedChequesRequired,
  priceListLookup,
  productDealFields,
  quotePlanDeal,
} from '@/lib/domain/financing-plans';
import { isTubewell, parseSolarAttributes, solarSiteComplete, solarSiteNotes } from '@/lib/domain/solar';
import { loadPlanContext, parseAdvance, planDealSchema, readJson, requireStaff } from '@/lib/server/financing';

const applicationSchema = planDealSchema.extend({
  applicationKey: z.string().uuid(),
  customerId: z.string().uuid(),
  guarantorIds: z.array(z.string().uuid()).max(3).default([]),
  months: z.number().int().min(1).max(60),
  verification: z.object({
    documentsCollected: z.array(z.string().max(200)).max(30).default([]),
    postDatedCheques: z.number().int().min(0).max(60).default(0),
  }).default({ documentsCollected: [], postDatedCheques: 0 }),
  /** Solar only: the customer's meter and property situation. */
  site: z.object({
    meterPhase: z.enum(['single', 'three', 'unknown']),
    occupancy: z.enum(['owner', 'tenant', 'unknown']),
  }).optional(),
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
  const { plan, product } = context;

  if (!canCreateApplication(plan)) {
    return NextResponse.json({ error: PARTNER_BANK_NOTICE }, { status: 422 });
  }

  const problems = [...planProductIssues(plan, product)];
  let solarNotes: string[] = [];
  if (product.category === 'solar') {
    const specs = parseSolarAttributes(product.attributes);
    if (!specs) problems.push('This solar product has no valid system specs.');
    else if (!solarSiteComplete(specs, body.site)) {
      problems.push(isTubewell(specs)
        ? 'Record whether the customer owns or leases the land for the tubewell.'
        : 'Record the customer\'s meter phase and property occupancy for solar.');
    } else {
      const site = solarSiteNotes(specs, body.site);
      problems.push(...site.blockers);
      solarNotes = site.notes;
    }
  }
  if (body.guarantorIds.length < plan.guarantors_required) {
    problems.push(`This plan requires ${plan.guarantors_required} guarantor(s).`);
  }
  const missingDocuments = plan.documents_required.filter((doc) => !body.verification.documentsCollected.includes(doc));
  if (missingDocuments.length) problems.push(`Documents not collected: ${missingDocuments.join(', ')}.`);
  const chequesRequired = postDatedChequesRequired(plan, productDealFields(product).cashPrice);
  if (body.verification.postDatedCheques < chequesRequired) {
    problems.push(`This deal requires ${chequesRequired} post-dated cheque(s).`);
  }
  if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 422 });

  const result = quotePlanDeal(plan, {
    ...productDealFields(product),
    advance,
    months: body.months,
    firstDueDate: body.firstDueDate,
    installmentPrice: priceListLookup(context.prices, product.product_id, body.months),
  });
  if (!result.ok) return NextResponse.json({ errors: result.errors }, { status: 422 });
  const { quote } = result;

  const { data: contractId, error } = await supabase.rpc('create_contract_application', {
    p_application: {
      application_key: body.applicationKey,
      customer_id: body.customerId,
      guarantor_ids: body.guarantorIds,
      product_id: product.product_id,
      plan_id: plan.plan_id,
      plan_version: plan.version,
      cash_price: quote.input.cashPrice,
      down_payment: quote.input.downPayment,
      months: body.months,
      first_due_date: body.firstDueDate,
      charge: quote.charge,
      upfront_fee: quote.upfrontFee,
      regular_installment: quote.regularInstallment,
      final_installment: quote.finalInstallment,
      calculation_version: quote.calculationVersion,
      documents_collected: body.verification.documentsCollected,
      post_dated_cheques: body.verification.postDatedCheques,
      snapshot: { quote, plan, product, ...(body.site ? { site: body.site, siteNotes: solarNotes } : {}) },
    },
  });

  if (error) {
    const status = STATUS_BY_SQLSTATE[error.code ?? ''] ?? 500;
    if (status === 500) console.error('create_contract_application failed', error.code);
    return NextResponse.json({ error: status === 500 ? 'Could not create the application' : error.message }, { status });
  }
  return NextResponse.json({ contractId, quote }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
