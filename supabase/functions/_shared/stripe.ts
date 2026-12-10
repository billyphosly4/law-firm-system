import Stripe from 'npm:stripe@23.3.0';

/**
 * Stripe runs only inside Edge Functions. STRIPE_SECRET_KEY and
 * STRIPE_WEBHOOK_SECRET are set with `supabase secrets set` and must never be
 * exposed through VITE_* variables or shipped in the desktop/web bundle.
 */
export function getStripe(): Stripe {
  const secret = Deno.env.get('STRIPE_SECRET_KEY');
  if (!secret) throw new Error('Missing STRIPE_SECRET_KEY');
  return new Stripe(secret, {
    httpClient: Stripe.createFetchHttpClient(),
  });
}
