/**
 * Supabase Server Client Configuration
 * 
 * Creates a Supabase client for server-side operations (Server Components, API routes, etc.)
 * Uses request-scoped SSR cookies by default. Privileged access must be explicitly
 * requested and fails if its service key is absent; it never falls back silently.
 * 
 * @module lib/supabase/server
 */

import { createClient } from '@supabase/supabase-js';
import { createServerClient as createSSRServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/**
 * Supabase project URL
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';

/**
 * Supabase service role key - Only use this in server-side code
 * This key bypasses RLS and should NEVER be exposed to the client
 */
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-service-key';

/**
 * Creates a Supabase client for server-side operations
 * 
 * @param {boolean} useServiceRole - Whether to use service role key (bypasses RLS)
 * @returns {Promise<SupabaseClient>} Configured Supabase client instance
 * 
 * @example
 * ```ts
 * // In a Server Component
 * import { createServerClient } from '@/lib/supabase/server';
 * const supabase = await createServerClient();
 * const { data } = await supabase.from('customers').select('*');
 * ```
 */
export async function createServerClient(useServiceRole = false) {
  if (useServiceRole) {
    if (supabaseServiceKey === 'placeholder-service-key') {
      throw new Error('Supabase service role is not configured');
    }
    return createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  // Use chunk-aware cookie auth for route handlers.
  // Note: In Next.js 16, cookies() returns a Promise
  const cookieStore = await cookies();
  return createSSRServerClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        // These clients are used by route handlers, where cookie writes are allowed.
        cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
      },
    },
  });
}

