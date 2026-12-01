import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  customerScript, guarantorScript, handoverIssues, pickRecorderMimeType, videoClipIssue, videoContentType,
  type StatementTerms,
} from '@/lib/domain/handover';
import { buildObjectPath } from '@/lib/supabase/documents';
import { HandoverDialog } from '@/components/contracts/HandoverDialog';
import { VideoStatementRecorder } from '@/components/contracts/VideoStatementRecorder';
import type { Contract } from '@/hooks/use-contracts';

declare const jest: typeof import('@jest/globals').jest;

const mockUpdate = jest.fn<(input: unknown) => Promise<void>>();
let mockVideos: unknown[] = [];
jest.mock('@/hooks/use-handover', () => ({
  useHandoverPeople: () => ({ data: { customerName: 'Ali Raza', guarantors: [{ guarantor_id: 'g-1', full_name: 'Bilal Khan' }] } }),
  useContractVideos: () => ({ data: mockVideos }),
  useSaveContractVideo: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));
jest.mock('@/hooks/use-contracts', () => ({
  useUpdateContractStatus: () => ({ mutateAsync: (input: unknown) => mockUpdate(input), isPending: false }),
}));
jest.mock('@/lib/supabase/documents', () => ({
  ...jest.requireActual<typeof import('@/lib/supabase/documents')>('@/lib/supabase/documents'),
  useSignedDocumentUrl: () => ({ data: 'blob:signed' }),
}));
jest.mock('@/lib/supabase/client', () => ({ supabase: {} }));

const terms: StatementTerms = {
  customerName: 'Ali Raza', productName: 'Redmi 15C', advance: 10_000, installment: 5_833,
  installmentCount: 6, intervalMonths: 1, firstDueDate: '2027-01-10',
};

describe('handover statement rules', () => {
  it('accepts recorder formats and normalises codecs', () => {
    expect(videoContentType('video/webm;codecs=vp8,opus')).toBe('video/webm');
    expect(videoContentType('video/quicktime')).toBe('video/quicktime');
    expect(videoContentType('image/png')).toBeNull();
    expect(pickRecorderMimeType((mime) => mime.startsWith('video/webm'))).toBe('video/webm;codecs=vp8,opus');
    expect(pickRecorderMimeType(() => false)).toBeNull();
  });

  it('keeps statements between 30 seconds and 2 minutes, under 50 MB', () => {
    expect(videoClipIssue(75, 9_000_000, 'video/webm')).toBeNull();
    expect(videoClipIssue(12, 1_000, 'video/webm')).toMatch(/too short/);
    expect(videoClipIssue(200, 1_000, 'video/mp4')).toMatch(/too long/);
    expect(videoClipIssue(60, 60 * 1024 * 1024, 'video/mp4')).toMatch(/50 MB/);
    expect(videoClipIssue(60, 1_000, 'image/png')).toMatch(/MP4, WebM or MOV/);
  });

  it('stores videos in the shop folder for the contract', () => {
    expect(buildObjectPath('handover-videos', 'shop-1', 'handover/c-1', 'video/webm', 'v1')).toBe('shop-1/handover/c-1/v1.webm');
    expect(() => buildObjectPath('handover-videos', 'shop-1', 'handover/c-1', 'image/png')).toThrow();
  });

  it('writes the script from the contract terms, monthly or harvest, in Urdu or English', () => {
    expect(customerScript(terms, 'en')).toContain('I will pay 6 installments of Rs 5,833 every month, starting 2027-01-10.');
    expect(customerScript({ ...terms, intervalMonths: 6, installmentCount: 4 }, 'en')[3]).toMatch(/every 6 months, after each harvest/);
    expect(customerScript(terms, 'ur')[0]).toContain('میرا نام Ali Raza ہے');
    expect(guarantorScript('Bilal Khan', terms, 'en')[1]).toBe("I am the guarantor for Ali Raza's installment purchase of the Redmi 15C.");
  });

  it('needs the customer statement; the guarantor statement is optional', () => {
    expect(handoverIssues([])).toEqual(["Record the customer's video statement."]);
    expect(handoverIssues([{ speaker: 'guarantor' }])).toHaveLength(1);
    expect(handoverIssues([{ speaker: 'customer' }])).toEqual([]);
  });
});

const contract = {
  contract_id: 'c-1', customer_id: 'cu-1', guarantor_id: null, shop_id: 'shop-1', product_name: 'Redmi 15C',
  product_price: 32_000, down_payment: 10_000, interest_rate: 0, monthly_installment: 5_833, total_months: 6,
  contract_status: 'approved', contract_pdf_url: null, signed_at: null, created_at: '', updated_at: '',
  plan_id: 'p-1', payment_interval_months: 1, first_due_date: '2027-01-10',
} satisfies Contract;

describe('handover dialog', () => {
  beforeEach(() => { mockUpdate.mockReset(); mockVideos = []; });

  it('blocks the handover until the customer statement is saved', () => {
    render(<HandoverDialog contract={contract} canConfirm onClose={() => {}} />);
    expect(screen.getByText(/Customer statement — Ali Raza/)).toBeTruthy();
    expect(screen.getByText(/Guarantor statement — Bilal Khan/)).toBeTruthy();
    expect(screen.getByText('(optional)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Confirm handover' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Record the customer's video statement/)).toBeTruthy();
  });

  it('shows the script when recording starts', () => {
    render(<HandoverDialog contract={contract} canConfirm onClose={() => {}} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Record statement/ })[0]);
    expect(screen.getByText(/میرا نام Ali Raza ہے/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByText('I have paid an advance of Rs 10,000.')).toBeTruthy();
  });

  it('confirms the handover once the statement is on file, and shows database refusals', async () => {
    mockVideos = [{ video_id: 'v-1', contract_id: 'c-1', speaker: 'customer', guarantor_id: null, storage_path: 'shop-1/handover/c-1/v.webm',
      content_type: 'video/webm', duration_seconds: 84, recorded_at: '2026-12-01T10:00:00Z' }];
    mockUpdate.mockRejectedValueOnce({ message: "Record the customer's video statement before handing over the product" });
    const onClose = jest.fn();
    render(<HandoverDialog contract={contract} canConfirm onClose={onClose} />);
    expect(screen.getByLabelText('Saved statement')).toBeTruthy();
    expect(screen.getByText(/1:24/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm handover' }));
    expect(await screen.findByText(/before handing over the product/)).toBeTruthy();
    mockUpdate.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm handover' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockUpdate).toHaveBeenLastCalledWith({ contractId: 'c-1', status: 'active' });
  });

  it('lets sales reps record but not confirm', () => {
    render(<HandoverDialog contract={contract} canConfirm={false} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Confirm handover' })).toBeNull();
    expect(screen.getByText(/A shop owner or credit manager confirms the handover/)).toBeTruthy();
  });
});

describe('recorder', () => {
  it('points to the phone camera upload when the browser cannot record', () => {
    render(<VideoStatementRecorder id="r" script={() => ['Line']} onSave={async () => {}} saving={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Start recording/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Upload from phone camera/);
    expect(screen.getByLabelText(/Upload from phone camera/)).toBeTruthy();
  });
});
