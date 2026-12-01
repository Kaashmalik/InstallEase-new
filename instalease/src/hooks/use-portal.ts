/**
 * Customer portal data (PORTAL-01).
 *
 * A customer login sees only customer records linked to it through an active,
 * staff-verified row in `customer_accounts`. Database policies enforce this;
 * the queries below are scoped the same way so the browser never requests
 * shop-wide data and filters it locally.
 *
 * @module hooks/use-portal
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import type { Contract } from '@/hooks/use-contracts';
import type { InstallmentWithDetails } from '@/hooks/use-installments';
import type { PaymentWithDetails } from '@/hooks/use-payments';

export interface PortalData {
  /** Customer records linked to this login; empty until staff verify it. */
  customerIds: string[];
  contracts: Contract[];
  installments: InstallmentWithDetails[];
  payments: PaymentWithDetails[];
}

const EMPTY: PortalData = { customerIds: [], contracts: [], installments: [], payments: [] };

export const portalQueryKey = (userId: string) => ['portal', userId] as const;

async function fetchPortalData(userId: string): Promise<PortalData> {
  const { data: links, error: linksError } = await supabase
    .from('customer_accounts')
    .select('customer_id')
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (linksError) throw linksError;

  const customerIds = (links ?? []).map((link) => link.customer_id as string);
  if (customerIds.length === 0) return EMPTY;

  const { data: contracts, error: contractsError } = await supabase
    .from('contracts')
    .select('*')
    .in('customer_id', customerIds)
    .order('created_at', { ascending: false });
  if (contractsError) throw contractsError;

  const contractIds = (contracts ?? []).map((contract) => contract.contract_id as string);
  if (contractIds.length === 0) return { ...EMPTY, customerIds };

  const [installments, payments] = await Promise.all([
    supabase
      .from('installments')
      .select('*, contracts(contract_id, product_name)')
      .in('contract_id', contractIds)
      .order('due_date', { ascending: true }),
    supabase
      .from('payments')
      .select('*, contracts(contract_id, product_name)')
      .in('contract_id', contractIds)
      .order('payment_date', { ascending: false }),
  ]);
  if (installments.error) throw installments.error;
  if (payments.error) throw payments.error;

  return {
    customerIds,
    contracts: (contracts ?? []) as Contract[],
    installments: (installments.data ?? []) as InstallmentWithDetails[],
    payments: (payments.data ?? []) as PaymentWithDetails[],
  };
}

/** Portal data for the signed-in customer login. */
export function usePortalData(userId: string | null) {
  return useQuery({
    queryKey: portalQueryKey(userId ?? ''),
    queryFn: () => fetchPortalData(userId as string),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
}
