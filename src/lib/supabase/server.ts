import 'server-only';
import { cookies, headers } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env';

/**
 * Supabase client for Server Components and Route Handlers, acting as the
 * signed-in user. API callers (tests, scripts) may instead send
 * `Authorization: Bearer <access token>`; RLS applies either way.
 */
export async function supabaseServer(): Promise<SupabaseClient> {
  const auth = (await headers()).get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) {
    return createClient(SUPABASE_URL, SUPABASE_KEY, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  const cookieStore = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** The signed-in user for this request (cookie session or Bearer token), or null. */
export async function currentUser(supabase: SupabaseClient) {
  const auth = (await headers()).get('authorization');
  const token = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : undefined;
  const { data: { user } } = await supabase.auth.getUser(token);
  return user;
}
