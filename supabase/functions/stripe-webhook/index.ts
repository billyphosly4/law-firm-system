import Stripe from 'npm:stripe@23.3.0';
import { corsHeaders } from '../_shared/http.ts';
import { createAdminClient } from '../_shared/supabase.ts';
import { getStripe } from '../_shared/stripe.ts';
import {
  graceDeadline,
  idOf,
  invoiceSubscriptionId,
  mapStripeSubscriptionStatus,
  metadataOf,
  safeErrorCode,
  subscriptionPeriod,
  subscriptionSeats,
} from '../_shared/billing.ts';

type Json = Record<string, unknown>;

/**
 * Stripe webhook. Deployed with verify_jwt = false because Stripe signs the
 * payload instead of presenting a Supabase JWT. The signature check below is
 * the authentication. Uses the service-role client to settle invoices and
 * sync subscription state.
 */
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  const signature = req.headers.get('stripe-signature');
  if (!webhookSecret) return new Response('Webhook secret missing', { status: 500 });
  if (!signature) return new Response('Missing stripe-signature header', { status: 400 });

  const payload = await req.text();
  let event: Stripe.Event;

  try {
    const stripe = getStripe();
    event = await stripe.webhooks.constructEventAsync(
      payload,
      signature,
      webhookSecret,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch (error) {
    console.error('[stripe-webhook] Signature verification failed', error);
    return new Response('Invalid signature', { status: 400, headers: corsHeaders });
  }

  const admin = createAdminClient();

  // Claim the event for idempotent processing when the ledger function exists.
  let claimId: string | null = null;
  let shouldProcess = true;
  try {
    const payloadHash = await sha256(payload);
    const { data: claim, error: claimError } = await admin.rpc('billing_claim_event', {
      p_provider: 'stripe',
      p_event_id: event.id,
      p_event_type: event.type,
      p_payload_hash: payloadHash,
      p_firm_id: extractFirmId(event),
    });
    if (!claimError && Array.isArray(claim) && claim.length > 0) {
      const row = claim[0] as Json;
      claimId = typeof row.event_row_id === 'string' ? row.event_row_id : null;
      shouldProcess = row.should_process === true;
    }
  } catch (error) {
    // If the claim ledger isn't available, fall back to best-effort processing.
    console.warn('[stripe-webhook] Claim ledger unavailable, continuing', error);
  }

  if (!shouldProcess) {
    return jsonResponse({ received: true, ignored: true });
  }

  try {
    await handleEvent(admin, event);
    if (claimId) {
      await admin.rpc('billing_finish_event', {
        p_event_row_id: claimId,
        p_status: 'processed',
        p_error_code: null,
      });
    }
    return jsonResponse({ received: true });
  } catch (error) {
    console.error('[stripe-webhook] Handler failed', error);
    if (claimId) {
      await admin.rpc('billing_finish_event', {
        p_event_row_id: claimId,
        p_status: 'failed',
        p_error_code: safeErrorCode(error instanceof Error ? error.message : 'handler_error'),
      });
    }
    return new Response('Webhook handler failed', { status: 500, headers: corsHeaders });
  }
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractFirmId(event: Stripe.Event): string | null {
  const obj = event.data.object as unknown as Json;
  const meta = metadataOf(obj);
  return meta.firm_id ?? null;
}

async function handleEvent(
  admin: ReturnType<typeof createAdminClient>,
  event: Stripe.Event,
): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === 'subscription' || session.metadata?.kind === 'firm_subscription') {
        await handleSubscriptionCheckoutCompleted(admin, session);
      } else {
        await handleInvoiceCheckoutCompleted(admin, session);
      }
      return;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subscription = event.data.object as unknown as Stripe.Subscription;
      await syncSubscription(admin, subscription, event.created);
      return;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object as unknown as Stripe.Invoice;
      await handleSubscriptionInvoice(admin, invoice, event.type === 'invoice.paid', event.created);
      return;
    }
    default:
      // Acknowledge unhandled events so Stripe doesn't retry forever.
      return;
  }
}

async function handleInvoiceCheckoutCompleted(
  admin: ReturnType<typeof createAdminClient>,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const invoiceId = session.metadata?.invoice_id;
  const firmId = session.metadata?.firm_id;
  if (!invoiceId || !firmId || session.payment_status !== 'paid') return;

  const paidAt = new Date().toISOString();
  const { error: invoiceError } = await admin
    .from('invoices')
    .update({
      status: 'paid',
      paid_at: paidAt,
      stripe_checkout_session_id: session.id,
    })
    .eq('id', invoiceId)
    .eq('firm_id', firmId);

  if (invoiceError) throw invoiceError;

  const paymentIntent =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  if (paymentIntent) {
    const { error: paymentError } = await admin.from('payments').upsert(
      {
        firm_id: firmId,
        invoice_id: invoiceId,
        amount_cents: session.amount_total ?? 0,
        currency: (session.currency ?? 'usd').toUpperCase(),
        status: 'succeeded',
        provider: 'stripe',
        provider_payment_id: paymentIntent,
        description: `Checkout ${session.id}`,
        paid_at: paidAt,
      },
      { onConflict: 'provider,provider_payment_id', ignoreDuplicates: true },
    );
    if (paymentError) throw paymentError;
  }
}

async function handleSubscriptionCheckoutCompleted(
  admin: ReturnType<typeof createAdminClient>,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const firmId = session.metadata?.firm_id ?? (typeof session.client_reference_id === 'string' ? session.client_reference_id : null);
  const planId = session.metadata?.plan_id ?? null;
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id ?? null;
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null;

  if (!firmId || !planId) return;

  // Mark checkout session as completed.
  await admin
    .from('billing_checkout_sessions')
    .update({
      status: 'completed',
      provider_session_id: session.id,
      provider_subscription_id: subscriptionId,
    })
    .eq('provider', 'stripe')
    .eq('provider_session_id', session.id);

  // If we have the subscription object id, fetch and sync it for authoritative periods.
  if (subscriptionId) {
    try {
      const stripe = getStripe();
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      await syncSubscription(admin, subscription, Math.floor(Date.now() / 1000), {
        firmId,
        planId,
        customerId,
      });
      return;
    } catch (error) {
      console.error('[stripe-webhook] Could not retrieve subscription after checkout', error);
    }
  }

  // Fallback: create/activate a local subscription record.
  await upsertFirmSubscription(admin, {
    firmId,
    planId,
    providerSubscriptionId: subscriptionId,
    providerCustomerId: customerId,
    status: 'active',
    periodStart: new Date().toISOString(),
    periodEnd: null,
    trialEndsAt: null,
    graceEndsAt: null,
    cancelAtPeriodEnd: false,
    seats: 1,
    eventCreated: Math.floor(Date.now() / 1000),
  });
}

async function syncSubscription(
  admin: ReturnType<typeof createAdminClient>,
  subscription: Stripe.Subscription,
  eventCreated: number,
  fallback?: { firmId: string; planId: string; customerId: string | null },
): Promise<void> {
  const meta = metadataOf(subscription as unknown);
  const firmId = meta.firm_id ?? fallback?.firmId ?? null;
  const planId = meta.plan_id ?? fallback?.planId ?? null;
  if (!firmId) return;

  // Resolve plan by id or key; if missing, keep existing plan by looking up current subscription.
  let resolvedPlanId = planId;
  if (!resolvedPlanId && meta.plan_key) {
    const { data: plan } = await admin
      .from('plans')
      .select('id')
      .eq('key', meta.plan_key)
      .maybeSingle();
    resolvedPlanId = (plan?.id as string | undefined) ?? null;
  }
  if (!resolvedPlanId) {
    const { data: existing } = await admin
      .from('subscriptions')
      .select('plan_id')
      .eq('provider', 'stripe')
      .eq('provider_subscription_id', subscription.id)
      .maybeSingle();
    resolvedPlanId = (existing?.plan_id as string | undefined) ?? null;
  }
  if (!resolvedPlanId) return;

  const status = mapStripeSubscriptionStatus(subscription.status);
  const period = subscriptionPeriod(subscription as unknown);
  const seats = subscriptionSeats(subscription as unknown) ?? 1;
  const customerId =
    typeof subscription.customer === 'string'
      ? subscription.customer
      : subscription.customer?.id ?? fallback?.customerId ?? null;
  const trialEnd = typeof subscription.trial_end === 'number'
    ? new Date(subscription.trial_end * 1000).toISOString()
    : null;
  const cancelAtPeriodEnd = subscription.cancel_at_period_end === true;
  const cancelledAt = typeof subscription.canceled_at === 'number'
    ? new Date(subscription.canceled_at * 1000).toISOString()
    : null;
  const graceEndsAt = status === 'grace_period' ? graceDeadline(new Date()) : null;

  await upsertFirmSubscription(admin, {
    firmId,
    planId: resolvedPlanId,
    providerSubscriptionId: subscription.id,
    providerCustomerId: customerId,
    status,
    periodStart: period.start,
    periodEnd: period.end,
    trialEndsAt: trialEnd,
    graceEndsAt,
    cancelAtPeriodEnd,
    seats,
    cancelledAt,
    endedAt: status === 'cancelled' || status === 'expired' ? (cancelledAt ?? new Date().toISOString()) : null,
    eventCreated,
  });
}

async function handleSubscriptionInvoice(
  admin: ReturnType<typeof createAdminClient>,
  invoice: Stripe.Invoice,
  paid: boolean,
  eventCreated: number,
): Promise<void> {
  const subscriptionId = invoiceSubscriptionId(invoice as unknown);
  if (!subscriptionId) return;

  const meta = metadataOf(invoice as unknown);
  const firmId = meta.firm_id ?? null;
  const planId = meta.plan_id ?? null;

  // Record the payment when we can identify the firm.
  const paymentIntent = typeof invoice.payment_intent === 'string'
    ? invoice.payment_intent
    : invoice.payment_intent?.id ?? null;

  if (firmId && paymentIntent) {
    const amount = typeof invoice.amount_paid === 'number' ? invoice.amount_paid : (invoice.amount_due ?? 0);
    await admin.from('payments').upsert(
      {
        firm_id: firmId,
        amount_cents: amount,
        currency: (invoice.currency ?? 'kes').toUpperCase(),
        status: paid ? 'succeeded' : 'failed',
        provider: 'stripe',
        provider_payment_id: paymentIntent,
        provider_invoice_id: invoice.id,
        description: paid ? `Subscription payment ${invoice.number ?? invoice.id}` : `Failed subscription payment ${invoice.number ?? invoice.id}`,
        paid_at: paid ? new Date().toISOString() : null,
      },
      { onConflict: 'provider,provider_payment_id', ignoreDuplicates: true },
    );
  }

  // Sync status based on invoice outcome.
  const { data: existing } = await admin
    .from('subscriptions')
    .select('id, firm_id, plan_id, current_period_start, current_period_end, seats, trial_ends_at')
    .eq('provider', 'stripe')
    .eq('provider_subscription_id', subscriptionId)
    .maybeSingle();

  const resolvedFirmId = firmId ?? (existing?.firm_id as string | undefined) ?? null;
  const resolvedPlanId = planId ?? (existing?.plan_id as string | undefined) ?? null;
  if (!resolvedFirmId || !resolvedPlanId) return;

  if (paid) {
    await upsertFirmSubscription(admin, {
      firmId: resolvedFirmId,
      planId: resolvedPlanId,
      providerSubscriptionId: subscriptionId,
      providerCustomerId: typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id ?? null,
      status: 'active',
      periodStart: (existing?.current_period_start as string | null) ?? new Date().toISOString(),
      periodEnd: (existing?.current_period_end as string | null) ?? null,
      trialEndsAt: (existing?.trial_ends_at as string | null) ?? null,
      graceEndsAt: null,
      cancelAtPeriodEnd: false,
      seats: (existing?.seats as number | undefined) ?? 1,
      eventCreated,
    });
  } else {
    await upsertFirmSubscription(admin, {
      firmId: resolvedFirmId,
      planId: resolvedPlanId,
      providerSubscriptionId: subscriptionId,
      providerCustomerId: typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id ?? null,
      status: 'grace_period',
      periodStart: (existing?.current_period_start as string | null) ?? new Date().toISOString(),
      periodEnd: (existing?.current_period_end as string | null) ?? null,
      trialEndsAt: (existing?.trial_ends_at as string | null) ?? null,
      graceEndsAt: graceDeadline(new Date()),
      cancelAtPeriodEnd: false,
      seats: (existing?.seats as number | undefined) ?? 1,
      eventCreated,
    });
  }
}

async function upsertFirmSubscription(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    firmId: string;
    planId: string;
    providerSubscriptionId: string | null;
    providerCustomerId: string | null;
    status: 'trial' | 'active' | 'past_due' | 'grace_period' | 'suspended' | 'cancelled' | 'expired';
    periodStart: string | null;
    periodEnd: string | null;
    trialEndsAt: string | null;
    graceEndsAt: string | null;
    cancelAtPeriodEnd: boolean;
    seats: number;
    cancelledAt?: string | null;
    endedAt?: string | null;
    eventCreated: number;
  },
): Promise<void> {
  const payload = {
    firm_id: input.firmId,
    plan_id: input.planId,
    status: input.status,
    provider: 'stripe',
    provider_subscription_id: input.providerSubscriptionId,
    provider_customer_id: input.providerCustomerId,
    current_period_start: input.periodStart,
    current_period_end: input.periodEnd,
    trial_ends_at: input.trialEndsAt,
    grace_ends_at: input.graceEndsAt,
    cancel_at_period_end: input.cancelAtPeriodEnd,
    cancelled_at: input.cancelledAt ?? null,
    ended_at: input.endedAt ?? null,
    seats: input.seats,
    last_provider_event_at: new Date(input.eventCreated * 1000).toISOString(),
    status_reason: 'stripe_webhook',
  };

  if (input.providerSubscriptionId) {
    const { data: existing } = await admin
      .from('subscriptions')
      .select('id')
      .eq('provider', 'stripe')
      .eq('provider_subscription_id', input.providerSubscriptionId)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await admin.from('subscriptions').update(payload).eq('id', existing.id);
      if (error) throw error;
      return;
    }
  }

  // No provider subscription id match: update the firm's current non-cancelled local row if present,
  // else insert a new one.
  const { data: current } = await admin
    .from('subscriptions')
    .select('id')
    .eq('firm_id', input.firmId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (current?.id) {
    const { error } = await admin.from('subscriptions').update(payload).eq('id', current.id);
    if (error) throw error;
    return;
  }

  const { error } = await admin.from('subscriptions').insert(payload);
  if (error) throw error;
}
