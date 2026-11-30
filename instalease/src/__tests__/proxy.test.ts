/** @jest-environment node */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { createServerClient, type CookieMethodsServer } from '@supabase/ssr';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { getSafeRedirectPath, isPublicRoute, matchesRoute } from '@/lib/auth/routes';

declare const jest: typeof import('@jest/globals').jest;
jest.mock('@supabase/ssr', () => ({ createServerClient: jest.fn() }));

const getUser = jest.fn<() => Promise<{
  data: { user: { id: string } | null };
  error: Error | null;
}>>();
const maybeSingle = jest.fn<() => Promise<{
  data: { role: string; is_active: boolean } | null;
  error: Error | null;
}>>();
const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle };
const from = jest.fn(() => query);
let cookies: CookieMethodsServer;
const originalURL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const authenticated = { data: { user: { id: 'verified-user' } }, error: null };

function request(path: string) {
  return new NextRequest(`https://app.example.test${path}`);
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://auth.example.test';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-key';
  getUser.mockResolvedValue({ data: { user: null }, error: null });
  maybeSingle.mockResolvedValue({ data: { role: 'shop_owner', is_active: true }, error: null });
  jest.mocked(createServerClient).mockImplementation((_url, _key, options) => {
    if (!('getAll' in options.cookies)) throw new Error('Expected modern SSR cookie methods');
    cookies = options.cookies;
    return { auth: { getUser }, from } as unknown as ReturnType<typeof createServerClient>;
  });
});

afterEach(() => {
  if (originalURL === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalURL;
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
});

describe('route boundaries', () => {
  it.each([
    '//evil.test',
    'https://evil.test',
    'javascript:alert(1)',
    '/\\evil.test',
    '/%2fevil.test',
    '/%5cevil.test',
    '/%0a/evil.test',
    '/bad%url',
    '/auth/login',
    '/.well-known/example',
    '/',
    null,
  ])('rejects unsafe or looping login destinations: %s', value => {
    expect(getSafeRedirectPath(value)).toBe('/dashboard');
  });

  it('preserves a valid internal destination including encoded search values', () => {
    expect(getSafeRedirectPath('/customers?search=Ali%20Raza#history'))
      .toBe('/customers?search=Ali%20Raza#history');
  });

  it('does not treat root as a prefix or public slugs as namespaces', () => {
    expect(isPublicRoute('/')).toBe(true);
    expect(isPublicRoute('/privacy/')).toBe(true);
    expect(isPublicRoute('/dashboard')).toBe(false);
    expect(isPublicRoute('/auth/login-extra')).toBe(false);
    expect(isPublicRoute('/privacy/private')).toBe(false);
    expect(matchesRoute('/super-admin/users', '/super-admin')).toBe(true);
    expect(matchesRoute('/super-admin-extra', '/super-admin')).toBe(false);
    expect(matchesRoute('/dashboard', '/')).toBe(false);
  });
});

describe('request authentication', () => {
  it.each(['/dashboard', '/customers', '/super-admin/users', '/applications/staff', '/auth/login-extra'])(
    'redirects anonymous requests to %s',
    async path => {
      const response = await proxy(request(path));
      expect(response.status).toBe(307);
      const location = new URL(response.headers.get('location')!);
      expect(location.pathname).toBe('/auth/login');
      expect(location.searchParams.get('redirect')).toBe(path);
      expect(from).not.toHaveBeenCalled();
    },
  );

  it.each(['/', '/auth/login', '/auth/signup', '/auth/verify-email', '/privacy', '/terms', '/support', '/monitoring'])(
    'keeps the public route %s available to visitors',
    async path => expect((await proxy(request(path))).status).toBe(200),
  );

  it('preserves the intended path and query without carrying unrelated login parameters', async () => {
    const response = await proxy(request('/customers?page=2'));
    const location = new URL(response.headers.get('location')!);
    expect(location.searchParams.get('redirect')).toBe('/customers?page=2');
    expect(location.searchParams.get('page')).toBeNull();
  });

  it('does not trust a client-provided access token without Auth verification', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: new Error('invalid token') });
    const forged = request('/dashboard');
    forged.cookies.set('sb-access-token', 'untrusted');
    expect((await proxy(forged)).status).toBe(307);
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();
  });

  it('uses the verified user ID when looking up permissions', async () => {
    getUser.mockResolvedValue(authenticated);
    expect((await proxy(request('/dashboard'))).status).toBe(200);
    expect(query.eq).toHaveBeenCalledWith('user_id', 'verified-user');
  });

  it.each([
    ['customer', '/super-admin/users', 403],
    ['shop_owner', '/super-admin', 403],
    ['super_admin', '/super-admin/users', 200],
    ['sales_rep', '/shop/settings', 403],
    ['credit_manager', '/applications/staff/review', 200],
    ['shop_owner', '/portal/customer', 403],
    ['customer', '/portal/customer', 200],
    ['unexpected-role', '/dashboard', 403],
  ])('enforces %s access to %s', async (role, path, status) => {
    getUser.mockResolvedValue(authenticated);
    maybeSingle.mockResolvedValue({ data: { role: String(role), is_active: true }, error: null });
    expect((await proxy(request(String(path)))).status).toBe(status);
  });

  it('denies inactive accounts and missing profiles rather than assigning a default role', async () => {
    getUser.mockResolvedValue(authenticated);
    maybeSingle.mockResolvedValue({ data: { role: 'super_admin', is_active: false }, error: null });
    expect((await proxy(request('/super-admin'))).status).toBe(403);
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await proxy(request('/portal/customer'))).status).toBe(403);
    expect((await proxy(request('/apply-shop'))).status).toBe(200);
  });

  it('fails closed on profile failures or Auth outages without exposing their details', async () => {
    getUser.mockResolvedValue(authenticated);
    maybeSingle.mockResolvedValue({ data: null, error: new Error('private database detail') });
    const response = await proxy(request('/dashboard'));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private database detail');
    getUser.mockRejectedValueOnce(new Error('Auth offline'));
    expect((await proxy(request('/dashboard'))).status).toBe(503);
  });

  it.each(['/dashboard', '/super-admin'])('retains all refreshed cookies on responses for %s', async path => {
    getUser.mockImplementationOnce(async () => {
      await cookies.setAll?.([
        { name: 'session.0', value: 'fresh', options: { path: '/', secure: true, httpOnly: true } },
        { name: 'session.1', value: '', options: { path: '/', maxAge: 0 } },
      ]);
      return authenticated;
    });
    const incoming = request(path);
    const response = await proxy(incoming);
    expect(incoming.cookies.get('session.0')?.value).toBe('fresh');
    expect(response.cookies.get('session.0')).toMatchObject({ value: 'fresh', secure: true, httpOnly: true });
    expect(response.cookies.get('session.1')?.maxAge).toBe(0);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps token-deletion cookies when redirecting to login', async () => {
    getUser.mockImplementationOnce(async () => {
      await cookies.setAll?.([{ name: 'session', value: '', options: { path: '/', maxAge: 0 } }]);
      return { data: { user: null }, error: null };
    });
    const response = await proxy(request('/dashboard'));
    expect(response.status).toBe(307);
    expect(response.cookies.get('session')?.maxAge).toBe(0);
  });

  it('leaves public pages accessible but protects private pages without configuration', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect((await proxy(request('/privacy'))).status).toBe(200);
    expect((await proxy(request('/dashboard'))).status).toBe(503);
    expect(createServerClient).not.toHaveBeenCalled();
  });
});
