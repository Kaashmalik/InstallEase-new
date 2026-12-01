/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/client', () => ({ supabase: {} }));

import { buildObjectPath, DocumentTypeError, toObjectPath } from '@/lib/supabase/documents';

const SHOP = '5a000000-0000-4000-8000-00000000000a';
const ID = '11111111-2222-4333-8444-555555555555';

describe('buildObjectPath', () => {
  it('puts objects under the tenant folder with a MIME-derived extension', () => {
    expect(buildObjectPath('customer-documents', SHOP, 'customers', 'image/jpeg', ID))
      .toBe(`${SHOP}/customers/${ID}.jpg`);
    expect(buildObjectPath('payment-slips', SHOP, 'slips', 'application/pdf', ID))
      .toBe(`${SHOP}/slips/${ID}.pdf`);
  });

  it('rejects types the bucket does not accept', () => {
    expect(() => buildObjectPath('customer-documents', SHOP, 'customers', 'application/pdf', ID))
      .toThrow(DocumentTypeError);
    expect(() => buildObjectPath('guarantor-signatures', SHOP, 'signatures', 'image/svg+xml', ID))
      .toThrow(DocumentTypeError);
  });

  it('generates unique paths by default', () => {
    const a = buildObjectPath('guarantor-signatures', SHOP, 'signatures', 'image/png');
    const b = buildObjectPath('guarantor-signatures', SHOP, 'signatures', 'image/png');
    expect(a).not.toBe(b);
  });
});

describe('toObjectPath', () => {
  it('returns stored paths unchanged', () => {
    expect(toObjectPath('customer-documents', `${SHOP}/customers/x.jpg`)).toBe(`${SHOP}/customers/x.jpg`);
  });

  it('extracts the path from legacy public URLs for the same bucket', () => {
    expect(toObjectPath('customer-documents',
      'https://abc.supabase.co/storage/v1/object/public/customer-documents/customers/cnic/1_front%20a.jpg'))
      .toBe('customers/cnic/1_front a.jpg');
  });

  it('refuses URLs for other buckets or other hosts paths', () => {
    expect(toObjectPath('customer-documents',
      'https://abc.supabase.co/storage/v1/object/public/avatars/u/me.png')).toBeNull();
    expect(toObjectPath('payment-slips', 'https://res.cloudinary.com/demo/image/upload/x.jpg')).toBeNull();
  });

  it('treats empty values as no document', () => {
    expect(toObjectPath('payment-slips', null)).toBeNull();
    expect(toObjectPath('payment-slips', '  ')).toBeNull();
  });
});
