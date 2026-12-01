/**
 * Financing catalogue hooks: products, price lists and financing plans for the
 * signed-in user's shop (RLS scopes every query), plus application creation
 * through POST /api/contracts.
 *
 * @module hooks/use-financing
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { useAuthStore } from '@/store/auth-store';
import { queryKeys } from '@/lib/query-keys';
import type { FinancingPlan, Product, ProductInstallmentPrice } from '@/lib/domain/financing-plans';
import type { Quote, QuoteError } from '@/lib/domain/installments';

const financingKeys = {
  products: (shopId: string) => ['financing', 'products', shopId] as const,
  prices: (shopId: string) => ['financing', 'prices', shopId] as const,
  plans: (shopId: string) => ['financing', 'plans', shopId] as const,
};

function useShopId() {
  return useAuthStore((state) => state.profile?.shop_id ?? null);
}

export function useProducts() {
  const shopId = useShopId();
  return useQuery({
    queryKey: financingKeys.products(shopId ?? ''),
    enabled: !!shopId,
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('product_id, name, brand, category, cash_price, is_active')
        .eq('shop_id', shopId as string)
        .order('name');
      if (error) throw error;
      return data as Product[];
    },
  });
}

export function usePriceList() {
  const shopId = useShopId();
  return useQuery({
    queryKey: financingKeys.prices(shopId ?? ''),
    enabled: !!shopId,
    queryFn: async (): Promise<ProductInstallmentPrice[]> => {
      const { data, error } = await supabase
        .from('product_installment_prices')
        .select('product_id, months, installment_price')
        .eq('shop_id', shopId as string)
        .order('months');
      if (error) throw error;
      return data as ProductInstallmentPrice[];
    },
  });
}

export function useFinancingPlans() {
  const shopId = useShopId();
  return useQuery({
    queryKey: financingKeys.plans(shopId ?? ''),
    enabled: !!shopId,
    queryFn: async (): Promise<FinancingPlan[]> => {
      const { data, error } = await supabase
        .from('financing_plans')
        .select('*')
        .eq('shop_id', shopId as string)
        .order('name');
      if (error) throw error;
      return data as FinancingPlan[];
    },
  });
}

/** Insert or update catalogue rows (owner/admin; RLS enforces it). */
export function useSaveCatalogue() {
  const queryClient = useQueryClient();
  const shopId = useShopId();

  return useMutation({
    mutationFn: async (change:
      | { table: 'products'; row: Partial<Product> & { product_id?: string } }
      | { table: 'financing_plans'; row: Partial<FinancingPlan> & { plan_id?: string } }
      | { table: 'product_installment_prices'; row: ProductInstallmentPrice; remove?: boolean }) => {
      if (!shopId) throw new Error('No shop is associated with this account');
      if (change.table === 'product_installment_prices') {
        const query = supabase.from('product_installment_prices');
        const { error } = change.remove
          ? await query.delete().eq('product_id', change.row.product_id).eq('months', change.row.months)
          : await query.upsert({ ...change.row, shop_id: shopId }, { onConflict: 'product_id,months' });
        if (error) throw error;
        return;
      }
      const idColumn = change.table === 'products' ? 'product_id' : 'plan_id';
      const id = (change.row as Record<string, unknown>)[idColumn] as string | undefined;
      const { error } = id
        ? await supabase.from(change.table).update(change.row).eq(idColumn, id)
        : await supabase.from(change.table).insert({ ...change.row, shop_id: shopId });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['financing'] }),
  });
}

export interface ApplicationRequest {
  applicationKey: string;
  customerId: string;
  guarantorIds: string[];
  planId: string;
  productId: string;
  advance: { mode: 'amount' | 'percent'; value: string };
  months: number;
  firstDueDate: string;
}

export class ApplicationError extends Error {
  constructor(message: string, readonly errors: QuoteError[] = []) {
    super(message);
    this.name = 'ApplicationError';
  }
}

/** Create a pending application; the server re-quotes and the database re-verifies. */
export function useCreateApplication() {
  const queryClient = useQueryClient();
  const shopId = useShopId();

  return useMutation({
    retry: false,
    mutationFn: async (application: ApplicationRequest): Promise<{ contractId: string; quote: Quote }> => {
      const response = await fetch('/api/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(application),
      });
      const body = await response.json().catch(() => ({})) as {
        contractId?: string; quote?: Quote; error?: string; errors?: QuoteError[];
      };
      if (!response.ok || !body.contractId || !body.quote) {
        throw new ApplicationError(body.error ?? 'The application could not be created', body.errors);
      }
      return { contractId: body.contractId, quote: body.quote };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.contracts.list(shopId ?? '') }),
  });
}
