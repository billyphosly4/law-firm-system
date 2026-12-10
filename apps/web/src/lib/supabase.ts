import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAuthStorage } from './auth-storage';

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
// Supabase's newer dashboard issues `sb_publishable_...` keys; older projects
// still call the same public credential the "anon key". Accept either name.
const key =
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  '';

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  const segment = parts[1];
  if (parts.length !== 3 || !segment) return null;
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  try {
    const parsed: unknown = JSON.parse(atob(padded));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Fails closed if a privileged key is ever placed in the client bundle. */
function assertPublishableKey(value: string): void {
  if (value.startsWith('sb_secret_')) {
    throw new Error('A secret Supabase key was found in client configuration.');
  }
  if (value.startsWith('sb_publishable_')) return;
  const payload = decodeJwtPayload(value);
  if (payload?.role === 'service_role') {
    throw new Error('A Supabase service-role key was found in client configuration.');
  }
}

function assertSafeUrl(value: string): void {
  const parsed = new URL(value);
  const isLocal = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocal) {
    throw new Error('VITE_SUPABASE_URL must use HTTPS (HTTP is allowed only for local Supabase).');
  }
}

function buildClient(): SupabaseClient {
  assertPublishableKey(key);
  assertSafeUrl(url);
  return createClient(url, key, {
    auth: {
      storage: createAuthStorage(),
      storageKey: 'lexflow-auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
    global: {
      headers: { 'x-application-name': 'lexflow' },
    },
  });
}

let client: SupabaseClient | null = null;
let configError: string | null = null;

if (!url || !key) {
  configError =
    'Missing VITE_SUPABASE_URL or a Supabase publishable key. Copy .env.example to .env at the repo root and fill in your project values.';
} else {
  try {
    client = buildClient();
  } catch (error) {
    configError = error instanceof Error ? error.message : 'Invalid Supabase configuration.';
  }
}

export const supabase = client;
export const supabaseConfigError = configError;
export const isSupabaseConfigured = client !== null;
