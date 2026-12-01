/**
 * Solar operations hooks: the shop's sizing assumptions and installation
 * tracking for solar/tubewell contracts. RLS scopes every query to the
 * signed-in user's shop (or, for customers, their linked contracts).
 *
 * @module hooks/use-solar-operations
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { useAuthStore } from '@/store/auth-store';
import { DEFAULT_SIZING, TUBEWELL_OVERSIZE, type SizingAssumptions } from '@/lib/domain/solar';
import type { InstallDates, InstallStatus, SolarInstallation } from '@/lib/domain/installations';

export interface SolarShopSettings extends SizingAssumptions {
  pumpOversize: number;
  /** False when the shop has not saved its own values (defaults in use). */
  custom: boolean;
}

export const DEFAULT_SOLAR_SETTINGS: SolarShopSettings = {
  ...DEFAULT_SIZING, pumpOversize: TUBEWELL_OVERSIZE, custom: false,
};

const keys = {
  settings: (shopId: string) => ['solar', 'settings', shopId] as const,
  installations: (shopId: string) => ['solar', 'installations', shopId] as const,
  mine: (userId: string) => ['solar', 'my-installations', userId] as const,
};

const useShopId = () => useAuthStore((state) => state.profile?.shop_id ?? null);

/** Shop sizing assumptions, falling back to the defaults. */
export function useSolarSettings() {
  const shopId = useShopId();
  return useQuery({
    queryKey: keys.settings(shopId ?? ''),
    enabled: !!shopId,
    queryFn: async (): Promise<SolarShopSettings> => {
      const { data, error } = await supabase
        .from('shop_solar_settings')
        .select('tariff_per_unit, units_per_kw_month, pump_oversize')
        .eq('shop_id', shopId as string)
        .maybeSingle();
      if (error) throw error;
      if (!data) return DEFAULT_SOLAR_SETTINGS;
      return {
        tariffPerUnit: Number(data.tariff_per_unit),
        unitsPerKwMonth: Number(data.units_per_kw_month),
        pumpOversize: Number(data.pump_oversize),
        custom: true,
      };
    },
  });
}

export function useSaveSolarSettings() {
  const shopId = useShopId();
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: async (settings: Omit<SolarShopSettings, 'custom'>) => {
      if (!shopId) throw new Error('No shop is associated with this account');
      const { error } = await supabase.from('shop_solar_settings').upsert({
        shop_id: shopId,
        tariff_per_unit: settings.tariffPerUnit,
        units_per_kw_month: settings.unitsPerKwMonth,
        pump_oversize: settings.pumpOversize,
      }, { onConflict: 'shop_id' });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['solar', 'settings'] }),
  });
}

export interface SolarContractRow {
  contract_id: string;
  product_name: string;
  contract_status: string;
  created_at: string | null;
  customer: { full_name: string; phone: string | null } | null;
  attributes: Record<string, unknown>;
  installation: SolarInstallation | null;
}

const INSTALLATION_COLUMNS = 'installation_id, contract_id, status, survey_date, installed_date, net_metering_applied_date, '
  + 'net_metering_approved_date, handed_over_date, net_metering_reference, customer_note, updated_at';

/** Staff: every solar contract in the shop with its installation, if tracking has started. */
export function useSolarContracts() {
  const shopId = useShopId();
  return useQuery({
    queryKey: keys.installations(shopId ?? ''),
    enabled: !!shopId,
    queryFn: async (): Promise<SolarContractRow[]> => {
      const [contracts, installations] = await Promise.all([
        supabase
          .from('contracts')
          .select('contract_id, product_name, contract_status, created_at, customers(full_name, phone), products!inner(category, attributes)')
          .eq('shop_id', shopId as string)
          .eq('products.category', 'solar')
          .order('created_at', { ascending: false }),
        supabase.from('solar_installations').select(INSTALLATION_COLUMNS).eq('shop_id', shopId as string),
      ]);
      if (contracts.error) throw contracts.error;
      if (installations.error) throw installations.error;
      const byContract = new Map((installations.data as unknown as SolarInstallation[])
        .map((row) => [row.contract_id, row]));
      return (contracts.data as unknown as {
        contract_id: string; product_name: string; contract_status: string; created_at: string | null;
        customers: { full_name: string; phone: string | null } | null;
        products: { attributes: Record<string, unknown> } | null;
      }[]).map((row) => ({
        contract_id: row.contract_id,
        product_name: row.product_name,
        contract_status: row.contract_status,
        created_at: row.created_at,
        customer: row.customers,
        attributes: row.products?.attributes ?? {},
        installation: byContract.get(row.contract_id) ?? null,
      }));
    },
  });
}

export interface InstallationUpdate extends InstallDates {
  contractId: string;
  status: InstallStatus;
  net_metering_reference: string | null;
  customer_note: string | null;
}

/** Start or update tracking; the database checks dates, order and closed states. */
export function useSaveInstallation() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: async ({ contractId, ...fields }: InstallationUpdate) => {
      const { data: existing, error: readError } = await supabase
        .from('solar_installations').select('installation_id').eq('contract_id', contractId).maybeSingle();
      if (readError) throw readError;
      const { error } = existing
        ? await supabase.from('solar_installations').update(fields).eq('installation_id', existing.installation_id)
        : await supabase.from('solar_installations').insert({ contract_id: contractId, ...fields });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['solar'] }),
  });
}

/** Customer portal: installations for the signed-in customer's linked contracts. */
export function useMyInstallations() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery({
    queryKey: keys.mine(userId ?? ''),
    enabled: !!userId,
    queryFn: async (): Promise<(SolarInstallation & { product_name: string | null; attributes: Record<string, unknown> })[]> => {
      const { data, error } = await supabase
        .from('solar_installations')
        .select(`${INSTALLATION_COLUMNS}, contracts(product_name, products(attributes))`);
      if (error) throw error;
      return (data as unknown as (SolarInstallation & {
        contracts: { product_name: string; products: { attributes: Record<string, unknown> } | null } | null;
      })[]).map(({ contracts, ...row }) => ({
        ...row,
        product_name: contracts?.product_name ?? null,
        attributes: contracts?.products?.attributes ?? {},
      }));
    },
  });
}
