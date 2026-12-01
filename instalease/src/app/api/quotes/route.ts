/**
 * POST /api/quotes — authoritative installment quote (roadmap FIN-02).
 *
 * Two request shapes:
 * - Plan quote: `{ planId, productId, advance: { mode: 'amount' | 'percent', value }, firstDueDate, months? }`.
 *   Uses the shop's plan limits and price list and returns `options` for every
 *   tenure the plan offers, plus `quote` when `months` is given.
 * - Raw quote: `{ cashPrice, downPayment, method, ..., installmentCount, frequency, firstDueDate }`
 *   with default limits (calculator use).
 *
 * Recomputes on the server; browser previews are never trusted. Stateless:
 * persists nothing. Applications are created by POST /api/contracts.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { createQuote, parsePercent, parsePkr, type QuoteInput } from '@/lib/domain/installments';
import {
  planOptions,
  planProductIssues,
  priceListLookup,
  productDealFields,
  quotePlanDeal,
} from '@/lib/domain/financing-plans';
import { loadPlanContext, parseAdvance, planDealSchema, readJson, requireStaff } from '@/lib/server/financing';

const noStore = { 'Cache-Control': 'no-store' };

export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const staff = await requireStaff(supabase);
  if (!staff.ok) return NextResponse.json({ error: staff.error }, { status: staff.status });

  const body = await readJson(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const fields = body as Record<string, unknown>;
  return 'planId' in fields ? planQuote(supabase, fields) : rawQuote(fields);
}

async function planQuote(supabase: Awaited<ReturnType<typeof createServerClient>>, body: Record<string, unknown>) {
  const parsed = planDealSchema.safeParse(body);
  const advance = parsed.success ? parseAdvance(parsed.data.advance) : null;
  const months = body.months === undefined ? undefined : Number(body.months);
  if (!parsed.success || !advance || (months !== undefined && !Number.isInteger(months))) {
    return NextResponse.json({ error: 'Invalid plan quote request' }, { status: 400 });
  }

  const context = await loadPlanContext(supabase, parsed.data.planId, parsed.data.productId);
  if (!context) return NextResponse.json({ error: 'Plan or product not available' }, { status: 404 });
  const issues = planProductIssues(context.plan, context.product);
  if (issues.length) return NextResponse.json({ error: issues.join(' ') }, { status: 422 });

  const deal = { ...productDealFields(context.product), advance, firstDueDate: parsed.data.firstDueDate };
  const priceFor = (m: number) => priceListLookup(context.prices, context.product.product_id, m);
  const options = planOptions(context.plan, deal, priceFor);
  const result = months === undefined
    ? undefined
    : quotePlanDeal(context.plan, { ...deal, months, installmentPrice: priceFor(months) });

  if (result && !result.ok) return NextResponse.json({ errors: result.errors, options }, { status: 422, headers: noStore });
  return NextResponse.json(
    { planVersion: context.plan.version, quote: result?.ok ? result.quote : undefined, options },
    { headers: noStore },
  );
}

function rawQuote(body: Record<string, unknown>) {
  // Amounts arrive as PKR strings (e.g. "3333.34") and are converted exactly.
  const amount = (value: unknown) => (value === undefined || value === '' ? undefined : parsePkr(value) ?? NaN);
  const rate = body.ratePercent === undefined ? undefined : parsePercent(body.ratePercent) ?? NaN;
  const input: QuoteInput = {
    cashPrice: amount(body.cashPrice) ?? NaN,
    downPayment: amount(body.downPayment) ?? 0,
    method: body.method as QuoteInput['method'],
    fixedCharge: amount(body.fixedCharge),
    installmentPrice: amount(body.installmentPrice),
    rateBasisPoints: rate,
    upfrontFee: amount(body.upfrontFee),
    installmentCount: Number(body.installmentCount),
    frequency: body.frequency as QuoteInput['frequency'],
    firstDueDate: String(body.firstDueDate ?? ''),
  };

  const result = createQuote(input);
  if (!result.ok) return NextResponse.json({ errors: result.errors }, { status: 422 });
  return NextResponse.json({ quote: result.quote }, { headers: noStore });
}
