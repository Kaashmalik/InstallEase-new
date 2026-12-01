/**
 * Handover video statements: list a contract's statements, the people on it,
 * and save a new statement (upload to the private bucket, then record it).
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { uploadPrivateDocument } from '@/lib/supabase/documents';
import { videoContentType, type ContractVideo, type Speaker } from '@/lib/domain/handover';

const videosKey = (contractId: string) => ['contract-videos', contractId] as const;

export function useContractVideos(contractId: string | null) {
  return useQuery({
    queryKey: videosKey(contractId ?? ''),
    enabled: !!contractId,
    queryFn: async (): Promise<ContractVideo[]> => {
      const { data, error } = await supabase
        .from('contract_videos')
        .select('video_id, contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds, recorded_at')
        .eq('contract_id', contractId as string)
        .order('recorded_at');
      if (error) throw error;
      return (data ?? []) as ContractVideo[];
    },
  });
}

export interface HandoverPeople {
  customerName: string;
  guarantors: { guarantor_id: string; full_name: string }[];
}

/** Customer name and the contract's guarantors (from contract_guarantors, falling back to the legacy column). */
export function useHandoverPeople(contract: { contract_id: string; customer_id: string; guarantor_id: string | null } | null) {
  return useQuery({
    queryKey: ['handover-people', contract?.contract_id ?? ''],
    enabled: !!contract,
    queryFn: async (): Promise<HandoverPeople> => {
      const c = contract as NonNullable<typeof contract>;
      const [{ data: customer }, { data: links }] = await Promise.all([
        supabase.from('customers').select('full_name').eq('customer_id', c.customer_id).maybeSingle(),
        supabase.from('contract_guarantors').select('guarantor_id').eq('contract_id', c.contract_id),
      ]);
      const ids = [...new Set([...(links ?? []).map((l: { guarantor_id: string }) => l.guarantor_id),
        ...(c.guarantor_id ? [c.guarantor_id] : [])])];
      const { data: guarantors } = ids.length
        ? await supabase.from('guarantors').select('guarantor_id, full_name').in('guarantor_id', ids)
        : { data: [] };
      return {
        customerName: (customer as { full_name?: string } | null)?.full_name ?? 'Customer',
        guarantors: (guarantors ?? []) as HandoverPeople['guarantors'],
      };
    },
  });
}

export interface SaveVideoInput {
  contractId: string;
  shopId: string;
  speaker: Speaker;
  guarantorId: string | null;
  blob: Blob;
  seconds: number;
}

export function useSaveContractVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ contractId, shopId, speaker, guarantorId, blob, seconds }: SaveVideoInput) => {
      const contentType = videoContentType(blob.type);
      if (!contentType) throw new Error('Use an MP4, WebM or MOV video.');
      // Recorders report codecs ("video/webm;codecs=vp8"); storage expects the bare type.
      const file = blob.type === contentType ? blob : new Blob([blob], { type: contentType });
      const path = await uploadPrivateDocument('handover-videos', shopId, `handover/${contractId}`, file);
      const { error } = await supabase.from('contract_videos').insert({
        contract_id: contractId,
        shop_id: shopId, // replaced by the database from the contract
        speaker,
        guarantor_id: guarantorId,
        storage_path: path,
        content_type: contentType,
        duration_seconds: Math.round(seconds),
      });
      if (error) throw error;
    },
    onSuccess: (_data, input) => queryClient.invalidateQueries({ queryKey: videosKey(input.contractId) }),
  });
}
