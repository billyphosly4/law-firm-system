import { json, preflight, requireString } from '../_shared/http.ts';
import { createAdminClient, createUserClient } from '../_shared/supabase.ts';
import { getStripe } from '../_shared/stripe.ts';

type Json = Record<string, unknown>;

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'Missing Authorization header' }, 401);

  const accessToken = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!accessToken) return json({ error: 'Missing bearer token' }, 401);

  const userClient = createUserClient(authorization);
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData.user) return json({ error: 'Invalid session' }, 401);

  let body: Json;
  try {
    body = (await req.json()) as Json;
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const kind = asString(body.kind) ?? (asString(body.planId) ? 'subscription' : 'invoice');

  if (kind === 'subscription') {
    return handleSubscriptionCheckout(userClient, authData.user.id, body);
  }

  return handleInvoiceCheckout(userClient, body);
});

async function handleInvoiceCheckout(
  userClient: ReturnType<typeof createUserClient>,
  body: Json,
): Promise<Response> {
  let invoiceId: string;
  try {
    invoiceId = requireString(body.invoiceId, 'invoiceId');
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid body' }, 400);
  }

  // RLS decides whether this caller can see the invoice at all.
  const { data: invoice, error: invoiceError } = await userClient
    .from('invoices')
    .select('id, firm_id, number, status, total_cents, currency')
    .eq('id', invoiceId)
    .maybeSingle();

  if (invoiceError) return json({ error: 'Could not load invoice' }, 500);
  if (!invoice) return json({ error: 'Invoice not found' }, 404);
  if (invoice.status === 'paid' || invoice.status === 'void') {
    return json({ error: 'Invoice is not payable' }, 409);
  }
  if (!Number.isInteger(invoice.total_cents) || invoice.total_cents <= 0) {
    return json({ error: 'Invoice total must be greater than zero' }, 400);
  }

  const { data: canManage } = await userClient.rpc('has_firm_permission', {
    target_firm_id: invoice.firm_id,
    target_permission: 'billing.manage',
  });
  if (canManage !== true) {
    return json({ error: 'You do not have permission to collect payment' }, 403);
  }

  const appUrl = Deno.env.get('APP_URL');
  if (!appUrl) return json({ error: 'APP_URL is not configured' }, 500);

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [
      {
        quantity: 1,
        price_data: {
          // Amount always comes from the database, never from the request body.
          currency: String(invoice.currency).toLowerCase(),
          unit_amount: invoice.total_cents,
          product_data: {
            name: `Invoice ${invoice.number}`,
            description: 'LexFlow legal services',
          },
        },
      },
    ],
    client_reference_id: invoice.id,
    metadata: { invoice_id: invoice.id, firm_id: invoice.firm_id },
    payment_intent_data: {
      metadata: { invoice_id: invoice.id, firm_id: invoice.firm_id },
    },
    success_url: `${appUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/billing/cancelled`,
  });

  if (!session.url) return json({ error: 'Stripe did not return a checkout URL' }, 502);

  const { error: saveError } = await userClient
    .from('invoices')
    .update({ stripe_checkout_session_id: session.id })
    .eq('id', invoice.id)
    .eq('firm_id', invoice.firm_id);

  if (saveError) return json({ error: 'Could not record the checkout session' }, 500);

  return json({ url: session.url }, 201);
}

async function handleSubscriptionCheckout(
  userClient: ReturnType<typeof createUserClient>,
  userId: string,
  body: Json,
): Promise<Response> {
  const planId = asString(body.planId);
  const requestedInterval = asString(body.interval);
  const requestedCurrency = asString(body.currency)?.toUpperCase() ?? null;
  const idempotencyKey = asString(body.idempotencyKey) ?? crypto.randomUUID();

  if (!planId) return json({ error: 'planId is required' }, 400);
  if (requestedInterval !== 'month' && requestedInterval !== 'year') {
    return json({ error: 'interval must be "month" or "year"' }, 400);
  }
  if (!requestedCurrency || !/^[A-Z]{3}$/.test(requestedCurrency)) {
    return json({ error: 'currency must be a 3-letter code' }, 400);
  }

  // Resolve the caller's active firm membership (RLS-scoped).
  const { data: membership, error: membershipError } = await userClient
    .from('firm_members')
    .select('firm_id, status')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (membershipError) return json({ error: 'Could not resolve firm membership' }, 500);
  if (!membership?.firm_id) return json({ error: 'No active firm membership found' }, 403);

  const firmId = String(membership.firm_id);

  const { data: canManage } = await userClient.rpc('has_firm_permission', {
    target_firm_id: firmId,
    target_permission: 'billing.manage',
  });
  if (canManage !== true) {
    return json({ error: 'You do not have permission to manage billing' }, 403);
  }

  // Plans are readable to authenticated users; load the selected plan.
  const { data: plan, error: planError } = await userClient
    .from('plans')
    .select('id, key, name, price_cents, currency, billing_interval, active, provider_price_id')
    .eq('id', planId)
    .maybeSingle();

  if (planError) return json({ error: 'Could not load plan' }, 500);
  if (!plan || plan.active !== true) return json({ error: 'Plan not found' }, 404);

  const planCurrency = String(plan.currency).toUpperCase();
  const planInterval = String(plan.billing_interval);
  if (planCurrency !== requestedCurrency) {
    return json({ error: 'Plan currency does not match the requested currency' }, 400);
  }
  if (planInterval !== requestedInterval) {
    return json({ error: 'Plan interval does not match the requested interval' }, 400);
  }
  if (!Number.isInteger(plan.price_cents) || plan.price_cents < 0) {
    return json({ error: 'Plan price is invalid' }, 400);
  }
  if (plan.price_cents === 0) {
    return json({ error: 'The trial plan cannot be purchased through checkout' }, 400);
  }

  const appUrl = Deno.env.get('APP_URL');
  if (!appUrl) return json({ error: 'APP_URL is not configured' }, 500);

  const admin = createAdminClient();

  // Idempotent checkout session: reuse an open session for the same key.
  const { data: existing, error: existingError } = await admin
    .from('billing_checkout_sessions')
    .select('id, provider_session_id, status')
    .eq('firm_id', firmId)
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existingError) return json({ error: 'Could not check existing checkout session' }, 500);

  if (existing?.provider_session_id && existing.status === 'open') {
    const stripe = getStripe();
    try {
      const prior = await stripe.checkout.sessions.retrieve(String(existing.provider_session_id));
      if (prior.url && prior.status === 'open') {
        return json({ url: prior.url }, 200);
      }
    } catch (_error) {
      // Fall through to create a fresh session.
    }
  }

  const stripe = getStripe();

  const lineItem = plan.provider_price_id
    ? { price: String(plan.provider_price_id), quantity: 1 }
    : {
        quantity: 1,
        price_data: {
          currency: planCurrency.toLowerCase(),
          unit_amount: plan.price_cents as number,
          recurring: { interval: planInterval === 'year' ? 'year' as const : 'month' as const },
          product_data: {
            name: `LexFlow ${String(plan.name)}`,
            description: `LexFlow ${String(plan.name)} plan (${planInterval}ly, per firm)`,
          },
        },
      };

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [lineItem],
    client_reference_id: firmId,
    metadata: {
      kind: 'firm_subscription',
      firm_id: firmId,
      plan_id: String(plan.id),
      plan_key: String(plan.key),
      interval: planInterval,
      currency: planCurrency,
      user_id: userId,
    },
    subscription_data: {
      metadata: {
        firm_id: firmId,
        plan_id: String(plan.id),
        plan_key: String(plan.key),
        interval: planInterval,
        currency: planCurrency,
      },
    },
    success_url: `${appUrl}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/billing/cancelled`,
  });

  if (!session.url) return json({ error: 'Stripe did not return a checkout URL' }, 502);

  // Record the checkout attempt (service role; table is not client-writable).
  const upsertPayload = {
    firm_id: firmId,
    plan_id: String(plan.id),
    created_by: userId,
    idempotency_key: idempotencyKey,
    provider: 'stripe',
    provider_session_id: session.id,
    provider_subscription_id:
      typeof session.subscription === 'string' ? session.subscription : null,
    seats: 1,
    status: 'open',
    expires_at: session.expires_at ? new Date(session.expires_at * 1000).toISOString() : null,
  };

  const { error: saveError } = await admin
    .from('billing_checkout_sessions')
    .upsert(upsertPayload, { onConflict: 'firm_id,idempotency_key' });

  if (saveError) {
    // The checkout session was created; return the URL anyway.
    console.error('[create-checkout-session] Could not record checkout session', saveError);
  }

  return json({ url: session.url }, 201);
}
