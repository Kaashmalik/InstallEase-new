/** @jest-environment node */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { createServerClient } from '@/lib/supabase/server';
import { POST } from '@/app/api/reminders/send/route';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@/lib/supabase/server', () => ({ createServerClient: jest.fn() }));

const getUser = jest.fn<() => Promise<{
  data: { user: { id: string } | null };
  error: Error | null;
}>>();
const maybeSingle = jest.fn<() => Promise<{
  data: { role: string; shop_id: string | null; is_active: boolean } | null;
  error: Error | null;
}>>();
const profileQuery = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle };
const installmentQuery = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  in: jest.fn().mockReturnThis(),
  gte: jest.fn().mockReturnThis(),
  lte: jest.fn().mockReturnThis(),
  data: [],
  error: null,
};
const settingsQuery = {
  select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(),
  maybeSingle: jest.fn(async () => ({ data: null, error: null })),
};
const from = jest.fn((table: string) =>
  table === 'users' ? profileQuery : table === 'notification_settings' ? settingsQuery : installmentQuery);
const rpc = jest.fn<(name: string, args: unknown) => Promise<unknown>>(async () => ({ data: [{ marked_overdue: 2, fees_applied: 1 }], error: null }));

beforeEach(() => {
  jest.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: null }, error: null });
  maybeSingle.mockResolvedValue({
    data: { role: 'shop_owner', shop_id: 'shop-a', is_active: true },
    error: null,
  });
  jest.mocked(createServerClient).mockResolvedValue({
    auth: { getUser }, from, rpc,
  } as unknown as Awaited<ReturnType<typeof createServerClient>>);
});

describe('reminder endpoint authorization', () => {
  it('rejects anonymous invocation before querying customer information', async () => {
    expect((await POST()).status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it.each(['customer', 'sales_rep', 'unexpected-role'])('rejects %s without dispatching reminders', async role => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    maybeSingle.mockResolvedValue({ data: { role, shop_id: 'shop-a', is_active: true }, error: null });
    expect((await POST()).status).toBe(403);
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('rejects inactive, unassigned and missing profiles', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    for (const profile of [
      { role: 'shop_owner', shop_id: 'shop-a', is_active: false },
      { role: 'shop_owner', shop_id: null, is_active: true },
      null,
    ]) {
      maybeSingle.mockResolvedValue({ data: profile, error: null });
      expect((await POST()).status).toBe(403);
    }
    expect(installmentQuery.select).not.toHaveBeenCalled();
  });

  it('fails closed on permission lookup failure', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    maybeSingle.mockResolvedValue({ data: null, error: new Error('private DB details') });
    const response = await POST();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private DB details');
  });

  it('scopes every installment query to the authorized shop', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    expect((await POST()).status).toBe(200);
    expect(profileQuery.eq).toHaveBeenCalledWith('user_id', 'user-a');
    expect(from.mock.calls.filter(([table]) => table === 'installments')).toHaveLength(1);
    expect(installmentQuery.eq).toHaveBeenCalledWith('shop_id', 'shop-a');
    expect(settingsQuery.eq).toHaveBeenCalledWith('shop_id', 'shop-a');
  });

  it('applies late fees for the authorized shop before reminding', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-a' } }, error: null });
    const response = await POST();
    expect(rpc).toHaveBeenCalledWith('apply_late_fees', { p_shop_id: 'shop-a' });
    expect((await response.json()).lateFees).toEqual({ marked_overdue: 2, fees_applied: 1 });
  });
});
