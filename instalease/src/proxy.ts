/**
 * Request-level authentication is a navigation safeguard, not a replacement
 * for authorization in APIs and database policies.
 */
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { canAccessRoute, isPublicRoute, isUserRole } from '@/lib/auth/routes';

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { pathname } = request.nextUrl;
  const publicRoute = isPublicRoute(pathname);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Redirects and errors must retain refresh/deletion cookies from getUser().
  const finish = (result: NextResponse = response) => {
    if (result !== response) {
      response.cookies.getAll().forEach(cookie => result.cookies.set(cookie));
    }
    result.headers.set('Cache-Control', 'private, no-store');
    return result;
  };

  if (!url || !key) {
    return finish(publicRoute ? response : new NextResponse('Authentication unavailable', { status: 503 }));
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        const previous = response.cookies.getAll();
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        previous.forEach(cookie => response.cookies.set(cookie));
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  try {
    // getSession() reads stored state; getUser() verifies identity with Auth.
    const { data: { user }, error } = await supabase.auth.getUser();

    if (error || !user) {
      if (publicRoute) return finish();
      const login = new URL('/auth/login', request.url);
      login.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
      return finish(NextResponse.redirect(login));
    }

    if (publicRoute) {
      if (pathname === '/' || pathname === '/auth/login' || pathname === '/auth/signup') {
        return finish(NextResponse.redirect(new URL('/dashboard', request.url)));
      }
      return finish();
    }

    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('role, is_active')
      .eq('user_id', user.id)
      .maybeSingle();

    if (profileError) {
      return finish(new NextResponse('Unable to verify access. Please retry.', { status: 503 }));
    }
    // An applicant may recover onboarding without receiving a default role.
    if (!profile && pathname === '/apply-shop') return finish();
    if (!profile?.is_active || !isUserRole(profile.role) || !canAccessRoute(pathname, profile.role)) {
      return finish(new NextResponse('Access denied', { status: 403 }));
    }
    return finish();
  } catch {
    return finish(publicRoute ? response : new NextResponse('Authentication unavailable', { status: 503 }));
  }
}

// API routes must enforce their own authentication/authorization.
export const config = {
  matcher: [
    '/((?!api/|api$|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
