/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/client', () => ({ supabase: {} }));

import { describeLinkError } from '@/components/customers/PortalAccessDialog';

describe('describeLinkError', () => {
  it('explains each database refusal without leaking account details', () => {
    expect(describeLinkError({ code: '22023' })).toMatch(/No active customer account/);
    expect(describeLinkError({ code: '23505' })).toMatch(/already has a linked account/);
    expect(describeLinkError({ code: '42501' })).toMatch(/do not have permission/);
  });

  it('falls back to a generic message', () => {
    expect(describeLinkError(new Error('network'))).toBe('Something went wrong. Please try again.');
    expect(describeLinkError(null)).toBe('Something went wrong. Please try again.');
  });
});
