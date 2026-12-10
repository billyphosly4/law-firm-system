import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

/** Public key name changed with the new API keys; accept either. */
function requirePublishableKey(): string {
  const value =
    Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (!value) {
    throw new Error(
      'Missing SUPABASE_ANON_KEY or SUPABASE_PUBLISHABLE_KEY environment variable',
    );
  }
  return value;
}

/**
 * SERVICE ROLE client. Server-side only.
 * Never return this client, its key, or privileged query results to a caller
 * that has not been authorized in the same function.
 */
export function createAdminClient(): SupabaseClient {
  return createClient(
    requireEnv('SUPABASE_URL'),
    requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Caller-scoped client: every query runs under the caller's JWT + RLS. */
export function createUserClient(authorization: string): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requirePublishableKey(), {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
