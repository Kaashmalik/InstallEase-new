/**
 * Server-side helpers for financing routes: staff authorization, request
 * parsing, and loading a plan/product/price list under the caller's session
 * (RLS keeps every read inside the caller's shop). Import only from route handlers.
 */
import { z } from 'zod';
import type { createServerClient } from '@/lib/supabase/server';
import { parsePercent, parsePkr } from '@/lib/domain/installments';
import type { AdvanceInput, FinancingPlan, Product, ProductInstallmentPrice } from '@/lib/domain/financing-plans';

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

export const STAFF_ROLES = ['shop_owner', 'admin', 'credit_manager', 'sales_rep'];

export type StaffCheck =
  | { ok: true; userId: string; shopId: string; role: string }
  | { ok: false; status: 401 | 403 | 503; error: string };

export async function requireStaff(supabase: Supabase): Promise<StaffCheck> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false, status: 401, error: 'Unauthorized' };

  const { data: profile, error } = await supabase
    .from('users')
    .select('role, shop_id, is_active')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) return { ok: false, status: 503, error: 'Unable to verify access' };
  if (!profile?.is_active || !profile.shop_id || !STAFF_ROLES.includes(profile.role)) {
    return { ok: false, status: 403, error: 'Access denied' };
  }
  return { ok: true, userId: user.id, shopId: profile.shop_id, role: profile.role };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** Advance as `{ mode: 'amount', value: '10000' }` or `{ mode: 'percent', value: '30' }`. */
const advanceSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('amount'), value: z.union([z.string(), z.number()]) }),
  z.object({ mode: z.literal('percent'), value: z.union([z.string(), z.number()]) }),
]);

export const planDealSchema = z.object({
  planId: z.string().uuid(),
  productId: z.string().uuid(),
  advance: advanceSchema,
  firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export function parseAdvance(advance: z.infer<typeof advanceSchema>): AdvanceInput | null {
  if (advance.mode === 'amount') {
    const amount = parsePkr(advance.value);
    return amount === null ? null : { mode: 'amount', amount };
  }
  const basisPoints = parsePercent(advance.value);
  return basisPoints === null || basisPoints > 10_000 ? null : { mode: 'percent', basisPoints };
}

export interface PlanContext {
  plan: FinancingPlan;
  product: Product;
  prices: ProductInstallmentPrice[];
}

/** Load an active plan and product of the caller's shop; null when unavailable. */
export async function loadPlanContext(
  supabase: Supabase,
  planId: string,
  productId: string,
): Promise<PlanContext | null> {
  const [plan, product, prices] = await Promise.all([
    supabase.from('financing_plans').select('*').eq('plan_id', planId).eq('is_active', true).maybeSingle(),
    supabase.from('products').select('*').eq('product_id', productId).eq('is_active', true).maybeSingle(),
    supabase.from('product_installment_prices').select('product_id, months, installment_price').eq('product_id', productId),
  ]);
  if (plan.error || product.error || prices.error) throw plan.error ?? product.error ?? prices.error;
  if (!plan.data || !product.data) return null;
  const planRow = plan.data as FinancingPlan;
  const productRow = product.data as Product;
  if (planRow.category !== null && planRow.category !== productRow.category) return null;
  return { plan: planRow, product: productRow, prices: (prices.data ?? []) as ProductInstallmentPrice[] };
}

