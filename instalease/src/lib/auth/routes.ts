import type { UserRole } from '@/store/auth-store';

const publicRoutes = new Set([
  '/',
  '/auth/login',
  '/auth/signup',
  '/auth/forgot-password',
  '/auth/verify-email',
  '/privacy',
  '/terms',
  '/support',
  '/demo',
  '/monitoring', // Sentry's configured ingestion tunnel must also work before sign-in.
]);

const roleRoutes: ReadonlyArray<{ path: string; roles: readonly UserRole[] }> = [
  { path: '/super-admin', roles: ['super_admin'] },
  { path: '/admin', roles: ['admin', 'super_admin'] },
  { path: '/shop/settings', roles: ['shop_owner', 'admin', 'super_admin'] },
  { path: '/portal/customer', roles: ['customer'] },
  { path: '/shop/installations', roles: ['sales_rep', 'credit_manager', 'shop_owner', 'admin', 'super_admin'] },
  { path: '/applications/staff', roles: ['sales_rep', 'credit_manager', 'shop_owner', 'admin', 'super_admin'] },
];

export function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || (route !== '/' && pathname.startsWith(`${route}/`));
}

export function isPublicRoute(pathname: string): boolean {
  return publicRoutes.has(pathname.replace(/\/+$/, '') || '/');
}

export function canAccessRoute(pathname: string, role: UserRole): boolean {
  return roleRoutes.every(rule => !matchesRoute(pathname, rule.path) || rule.roles.includes(role));
}

export function isUserRole(role: unknown): role is UserRole {
  return ['super_admin', 'admin', 'shop_owner', 'credit_manager', 'sales_rep', 'customer']
    .some(knownRole => knownRole === role);
}

/** URLSearchParams already decodes once. Return only an internal application URL. */
export function getSafeRedirectPath(value: string | null): string {
  const fallback = '/dashboard';
  if (!value || !value.startsWith('/') || /[\\\u0000-\u0020\u007f]/.test(value)) return fallback;
  try {
    const decoded = decodeURIComponent(value.split(/[?#]/, 1)[0]);
    if (decoded.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(decoded)) return fallback;
    const url = new URL(value, 'https://internal.invalid');
    if (url.origin !== 'https://internal.invalid' || url.pathname === '/' ||
      matchesRoute(url.pathname, '/auth') || matchesRoute(url.pathname, '/.well-known')) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
