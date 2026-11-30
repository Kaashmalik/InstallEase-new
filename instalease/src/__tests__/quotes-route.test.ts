/** @jest-environment node */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { POST } from '@/app/api/quotes/route';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/server', () => ({ createServerClient: jest.fn() }));

let user: { id: string } | null;
let profile: { role: string; shop_id: string | null; is_active: boolean } | null;

beforeEach(() => {
  user = { id: 'u1' };
  profile = { role: 'sales_rep', shop_id: 'shop-a', is_active: true };
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: profile, error: null }),
  };
  jest.mocked(createServerClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from: () => query,
  } as unknown as Awaited<ReturnType<typeof createServerClient>>);
});

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/quotes', { method: 'POST', body: JSON.stringify(body) });
const valid = {
  cashPrice: '120000', downPayment: '30000', method: 'zero_charge',
  installmentCount: 12, frequency: 'monthly', firstDueDate: '2027-01-15',
};

describe('POST /api/quotes', () => {
  it('rejects anonymous callers', async () => {
    user = null;
    expect((await POST(request(valid))).status).toBe(401);
  });

  it('rejects customers and inactive staff', async () => {
    profile = { role: 'customer', shop_id: 'shop-a', is_active: true };
    expect((await POST(request(valid))).status).toBe(403);
    profile = { role: 'sales_rep', shop_id: 'shop-a', is_active: false };
    expect((await POST(request(valid))).status).toBe(403);
  });

  it('returns the authoritative schedule in paisa', async () => {
    const response = await POST(request(valid));
    const { quote } = await response.json() as { quote: { totalPayable: number; schedule: unknown[] } };
    expect(response.status).toBe(200);
    expect(quote.totalPayable).toBe(12_000_000);
    expect(quote.schedule).toHaveLength(12);
  });

  it('returns field errors for invalid input', async () => {
    const response = await POST(request({ ...valid, cashPrice: '12.345', method: 'reducing_balance' }));
    const { errors } = await response.json() as { errors: { field: string; code: string }[] };
    expect(response.status).toBe(422);
    expect(errors).toEqual(expect.arrayContaining([
      { field: 'cashPrice', code: 'INVALID_AMOUNT' },
      { field: 'method', code: 'INVALID_METHOD' },
    ]));
  });

  it('rejects malformed bodies', async () => {
    expect((await POST(new NextRequest('http://localhost/api/quotes', { method: 'POST', body: '[' }))).status).toBe(400);
    expect((await POST(request([1, 2]))).status).toBe(400);
  });
});
