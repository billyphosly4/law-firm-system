/**
 * Provider-agnostic billing primitives for Edge Functions.
 *
 * Stripe moved subscription periods from the subscription to its items (API
 * 2025-03-31.basil) and moved the invoice -> subscription link under
 * `invoice.parent.subscription_details`. The helpers below read the modern
 * shape first and the legacy shape second, so the webhook keeps working across
 * API versions and webhook endpoint upgrades.
 */

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'suspended'
  | 'cancelled'
  | 'expired';

export type UsageMetric = 'members' | 'seats' | 'storage' | 'storage_bytes';

export const GRANTING_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'trial',
  'active',
  'grace_period',
]);

export const LIVE_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'trial',
  'active',
  'grace_period',
  'past_due',
]);

type JsonRecord = Record<string, unknown>;

/** A permanent condition: the event is valid but not actionable for LexFlow. */
export class IgnoredEventError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'IgnoredEventError';
  }
}

/** A transient condition: return 5xx so the provider retries the event. */
export class RetryableBillingError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'RetryableBillingError';
  }
}

function record(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function unixToIso(value: unknown): string | null {
  const seconds = numberOrNull(value);
  return seconds === null ? null : new Date(seconds * 1000).toISOString();
}

export function safeErrorCode(value: unknown, fallback = 'unknown_error'): string {
  const raw = typeof value === 'string' ? value : fallback;
  const normalized = raw.replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 80);
  return normalized.length > 0 ? normalized : fallback;
}

/** Stripe object id from either `"sub_123"` or `{ id: "sub_123" }`. */
export function idOf(value: unknown): string | null {
  if (typeof value === 'string') return value.length > 0 ? value : null;
  const object = record(value);
  return object ? stringOrNull(object.id) : null;
}

export function metadataOf(value: unknown): Record<string, string> {
  const raw = record(record(value)?.metadata);
  if (!raw) return {};

  const metadata: Record<string, string> = {};
  for (const [key, entry] of Object.entries(raw)) {
    if (typeof entry === 'string') metadata[key] = entry;
    else if (typeof entry === 'number' || typeof entry === 'boolean') {
      metadata[key] = String(entry);
    }
  }
  return metadata;
}

/**
 * Stripe's past_due is a dunning window. LexFlow models that as an explicit,
 * time-boxed `grace_period`; `unpaid` and `paused` lose access entirely.
 */
export function mapStripeSubscriptionStatus(status: unknown): SubscriptionStatus {
  switch (status) {
    case 'trialing':
      return 'trial';
    case 'active':
      return 'active';
    case 'past_due':
      return 'grace_period';
    case 'unpaid':
    case 'paused':
      return 'suspended';
    case 'incomplete':
      return 'past_due';
    case 'incomplete_expired':
    case 'canceled':
      return status === 'canceled' ? 'cancelled' : 'expired';
    default:
      return 'suspended';
  }
}

export interface SubscriptionPeriod {
  start: string | null;
  end: string | null;
}

/**
 * For multi-item subscriptions the conservative access window is the latest
 * item start and the earliest item end. Single-item subscriptions (the normal
 * case) are unaffected.
 */
export function subscriptionPeriod(subscription: unknown): SubscriptionPeriod {
  const sub = record(subscription);
  const items = record(sub?.items);
  const data = Array.isArray(items?.data) ? items.data : [];

  let start: number | null = null;
  let end: number | null = null;

  for (const item of data) {
    const entry = record(item);
    const itemStart = numberOrNull(entry?.current_period_start);
    const itemEnd = numberOrNull(entry?.current_period_end);

    if (itemStart !== null && (start === null || itemStart > start)) start = itemStart;
    if (itemEnd !== null && (end === null || itemEnd < end)) end = itemEnd;
  }

  if (start === null && end === null) {
    start = numberOrNull(sub?.current_period_start);
    end = numberOrNull(sub?.current_period_end);
  }

  return { start: unixToIso(start), end: unixToIso(end) };
}

export function subscriptionSeats(subscription: unknown): number | null {
  const sub = record(subscription);
  const items = record(sub?.items);
  const data = Array.isArray(items?.data) ? items.data : [];

  let seats = 0;
  for (const item of data) {
    const quantity = numberOrNull(record(item)?.quantity);
    if (quantity !== null && quantity > 0) seats += quantity;
  }
  if (seats > 0) return Math.trunc(seats);

  const fromMetadata = Number.parseInt(metadataOf(sub).seats ?? '', 10);
  return Number.isInteger(fromMetadata) && fromMetadata > 0 ? fromMetadata : null;
}

/** Invoice -> subscription id, modern (`parent`) and legacy locations. */
export function invoiceSubscriptionId(invoice: unknown): string | null {
  const value = record(invoice);
  if (!value) return null;

  const parent = record(value.parent);
  const parentDetails = record(parent?.subscription_details);
  const legacyDetails = record(value.subscription_details);

  return (
    idOf(parentDetails?.subscription) ??
    idOf(legacyDetails?.subscription) ??
    idOf(value.subscription)
  );
}

/** Payment intent id, including the newer invoice payments list. */
export function invoicePaymentIntentId(invoice: unknown): string | null {
  const value = record(invoice);
  if (!value) return null;

  const payments = record(value.payments);
  const data = Array.isArray(payments?.data) ? payments.data : [];
  for (const entry of data) {
    const payment = record(record(entry)?.payment);
    const intent = idOf(payment?.payment_intent);
    if (intent) return intent;
  }

  return idOf(value.payment_intent);
}

/** Metadata inherited from the subscription that generated an invoice. */
export function invoiceSubscriptionMetadata(invoice: unknown): Record<string, string> {
  const value = record(invoice);
  if (!value) return {};

  const parentDetails = record(record(value.parent)?.subscription_details);
  const legacyDetails = record(value.subscription_details);

  return {
    ...metadataOf(value),
    ...metadataOf(legacyDetails),
    ...metadataOf(parentDetails),
  };
}

export function invoiceFirmId(invoice: unknown): string | null {
  return invoiceSubscriptionMetadata(invoice).firm_id ?? null;
}

export function invoicePlanId(invoice: unknown): string | null {
  return invoiceSubscriptionMetadata(invoice).plan_id ?? null;
}

/** Grace window applied when a subscription enters payment retry. */
export function gracePeriodHours(): number {
  const raw = Deno.env.get('BILLING_GRACE_PERIOD_HOURS');
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed <= 0) return 72;
  return Math.min(parsed, 720);
}

export function graceDeadline(now = new Date()): string {
  return new Date(now.getTime() + gracePeriodHours() * 60 * 60 * 1000).toISOString();
}
