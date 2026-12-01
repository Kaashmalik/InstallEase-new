'use client';

/**
 * Product handover: record the customer's video statement (required) and
 * guarantors' statements (optional), then confirm the handover, which makes
 * the contract active. The database refuses the handover without the
 * customer's statement.
 */

import { useState } from 'react';
import { CheckCircle2, Circle, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useUpdateContractStatus, type Contract } from '@/hooks/use-contracts';
import { useContractVideos, useHandoverPeople, useSaveContractVideo } from '@/hooks/use-handover';
import { useSignedDocumentUrl } from '@/lib/supabase/documents';
import {
  customerScript, formatClock, guarantorScript, handoverIssues, type ContractVideo, type ScriptLang, type StatementTerms,
} from '@/lib/domain/handover';
import { errorMessage } from '@/lib/utils/error-message';
import { VideoStatementRecorder } from './VideoStatementRecorder';

function SavedVideo({ video }: { video: ContractVideo }) {
  const { data: url } = useSignedDocumentUrl('handover-videos', video.storage_path);
  return (
    <div className="space-y-1">
      {url
        ? <video src={url} controls playsInline preload="metadata" aria-label="Saved statement" className="max-h-56 w-full rounded-lg bg-black" />
        : <div className="h-24 rounded-lg bg-muted" />}
      <p className="text-xs text-muted-foreground">
        {formatClock(video.duration_seconds)} · recorded {new Date(video.recorded_at).toLocaleString('en-PK')}
      </p>
    </div>
  );
}

function Section({ title, done, optional, children }: { title: string; done: boolean; optional?: boolean; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="flex items-center gap-2 font-medium">
        {done
          ? <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
          : <Circle className="size-5 text-muted-foreground" aria-hidden />}
        {title}
        {optional && <span className="text-xs font-normal text-muted-foreground">(optional)</span>}
        <span className="sr-only">{done ? '— recorded' : '— not recorded yet'}</span>
      </h3>
      {children}
    </section>
  );
}

export function HandoverDialog({ contract, onClose, canConfirm }: {
  contract: Contract | null;
  onClose: () => void;
  /** Owners, credit managers and admins confirm; sales reps can record. */
  canConfirm: boolean;
}) {
  const { data: people } = useHandoverPeople(contract);
  const { data: videos = [] } = useContractVideos(contract?.contract_id ?? null);
  const save = useSaveContractVideo();
  const updateStatus = useUpdateContractStatus();
  const [recording, setRecording] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  if (!contract) return null;
  const terms: StatementTerms = {
    customerName: people?.customerName ?? 'Customer',
    productName: contract.product_name,
    advance: Number(contract.down_payment),
    installment: Number(contract.monthly_installment),
    installmentCount: contract.total_months,
    intervalMonths: contract.payment_interval_months ?? 1,
    firstDueDate: contract.first_due_date ?? null,
  };
  const customerVideos = videos.filter((v) => v.speaker === 'customer');
  const issues = handoverIssues(videos);

  const saveVideo = (speaker: 'customer' | 'guarantor', guarantorId: string | null) => async (blob: Blob, seconds: number) => {
    await save.mutateAsync({ contractId: contract.contract_id, shopId: contract.shop_id, speaker, guarantorId, blob, seconds });
    setRecording(null);
    setMessage('Statement saved.');
  };

  const confirm = async () => {
    setMessage(null);
    try {
      await updateStatus.mutateAsync({ contractId: contract.contract_id, status: 'active' });
      onClose();
    } catch (cause) {
      setMessage(errorMessage(cause, 'The handover could not be confirmed.'));
    }
  };

  const recorderFor = (key: string, speaker: 'customer' | 'guarantor', guarantorId: string | null, script: (lang: ScriptLang) => string[], hasVideo: boolean) =>
    recording === key
      ? <VideoStatementRecorder id={key} script={script} onSave={saveVideo(speaker, guarantorId)} saving={save.isPending} />
      : (
        <Button type="button" variant={hasVideo ? 'outline' : 'default'} onClick={() => { setMessage(null); setRecording(key); }}>
          <Video className="mr-2 size-4" aria-hidden /> {hasVideo ? 'Record again' : 'Record statement'}
        </Button>
      );

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Hand over: {contract.product_name}</DialogTitle>
          <DialogDescription>
            Record a 1–2 minute video of the customer confirming the deal before handing over the product.
            Videos are private to your shop.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Section title={`Customer statement — ${terms.customerName}`} done={customerVideos.length > 0}>
            {customerVideos.map((video) => <SavedVideo key={video.video_id} video={video} />)}
            {recorderFor('customer', 'customer', null, (lang) => customerScript(terms, lang), customerVideos.length > 0)}
          </Section>

          {(people?.guarantors ?? []).map((guarantor) => {
            const own = videos.filter((v) => v.guarantor_id === guarantor.guarantor_id);
            return (
              <Section key={guarantor.guarantor_id} title={`Guarantor statement — ${guarantor.full_name}`} done={own.length > 0} optional>
                {own.map((video) => <SavedVideo key={video.video_id} video={video} />)}
                {recorderFor(`g-${guarantor.guarantor_id}`, 'guarantor', guarantor.guarantor_id,
                  (lang) => guarantorScript(guarantor.full_name, terms, lang), own.length > 0)}
              </Section>
            );
          })}

          {message && <p role="status" className="text-sm">{message}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="text-sm text-muted-foreground">
              {issues.length ? issues.join(' ') : 'Ready: the customer’s statement is on file.'}
              {!canConfirm && ' A shop owner or credit manager confirms the handover.'}
            </div>
            {canConfirm && (
              <Button type="button" onClick={confirm} disabled={issues.length > 0 || updateStatus.isPending}>
                {updateStatus.isPending ? 'Confirming…' : 'Confirm handover'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
