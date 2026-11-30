/**
 * POST /api/quotes — authoritative installment quote (roadmap FIN-02).
 *
 * Recomputes the schedule on the server from raw inputs; browser previews are
 * never trusted. Stateless: it persists nothing. Contract activation must call
 * the same engine again inside its own transaction.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { createQuote, parsePkr, type QuoteInput } from '@/lib/domain/installments';

const STAFF_ROLES = ['shop_owner', 'admin', 'credit_manager', 'sales_rep'];

export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile, error: profileError } = await supabase
    .from('users')
    .select('role, shop_id, is_active')
    .eq('user_id', user.id)
    .maybeSingle();
  if (profileError) return NextResponse.json({ error: 'Unable to verify access' }, { status: 503 });
  if (!profile?.is_active || !profile.shop_id || !STAFF_ROLES.includes(profile.role)) {
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // Amounts arrive as PKR strings (e.g. "3333.34") and are converted exactly.
  const amount = (value: unknown) => (value === undefined || value === '' ? undefined : parsePkr(value) ?? NaN);
  const input: QuoteInput = {
    cashPrice: amount(body.cashPrice) ?? NaN,
    downPayment: amount(body.downPayment) ?? 0,
    method: body.method as QuoteInput['method'],
    fixedCharge: amount(body.fixedCharge),
    installmentCount: Number(body.installmentCount),
    frequency: body.frequency as QuoteInput['frequency'],
    firstDueDate: String(body.firstDueDate ?? ''),
  };

  const result = createQuote(input);
  if (!result.ok) return NextResponse.json({ errors: result.errors }, { status: 422 });
  return NextResponse.json({ quote: result.quote }, { headers: { 'Cache-Control': 'no-store' } });
}
