/**
 * Billing catalog and money formatting.
 *
 * Prices are stored as integer minor units (cents) to match the database
 * `price_cents` column. KES is a whole-shilling-priced currency in this
 * product, but we still store minor units (100 cents = 1 KES) so the money
 * column stays consistent across currencies.
 */

export type BillingInterval = 'month' | 'year';

export interface PlanTier {
  /** Stable tier identifier used in plan keys (e.g. "starter"). */
  tier: 'trial' | 'starter' | 'practice' | 'chambers';
  name: string;
  /** Display label when a qualifier is needed. */
  label: string;
  description: string;
  /** Highlight this tier in the pricing UI. */
  featured?: boolean;
  monthlyPriceCents: number | null;
  yearlyPriceCents: number | null;
  currency: 'KES';
  /** Human seat limit label/number; null means unlimited. */
  seats: number | null;
  /** Max active (non-archived) matters; null means unlimited. */
  matters: number | null;
  /** Storage limit in bytes; null means unlimited. */
  storageBytes: number | null;
  /** Feature flags that must be present on the plan row. */
  features: Record<string, boolean>;
  /** Bullet points for the pricing card. */
  highlights: string[];
}

export const PLAN_TIERS: readonly PlanTier[] = [
  {
    tier: 'trial',
    name: 'Trial',
    label: 'Trial',
    description: '14-day trial on firm creation.',
    monthlyPriceCents: 0,
    yearlyPriceCents: 0,
    currency: 'KES',
    seats: 3,
    matters: 15,
    storageBytes: 2 * 1024 * 1024 * 1024,
    features: { documents: true },
    highlights: ['Up to 3 users', 'Up to 15 active matters', '2 GB storage', '14-day trial'],
  },
  {
    tier: 'starter',
    name: 'Starter',
    label: 'Starter',
    description: 'For small practices getting started.',
    monthlyPriceCents: 300_000, // KES 3,000
    yearlyPriceCents: 3_000_000, // KES 30,000 (2 months free)
    currency: 'KES',
    seats: 3,
    matters: null,
    storageBytes: 10 * 1024 * 1024 * 1024,
    features: { documents: true },
    highlights: ['Up to 3 users', 'Unlimited matters', '10 GB storage'],
  },
  {
    tier: 'practice',
    name: 'Practice',
    label: 'Practice (Pro)',
    description: 'For growing firms that need collaboration and billing.',
    featured: true,
    monthlyPriceCents: 850_000, // KES 8,500
    yearlyPriceCents: 8_500_000, // KES 85,000 (2 months free)
    currency: 'KES',
    seats: 15,
    matters: null,
    storageBytes: 100 * 1024 * 1024 * 1024,
    features: { documents: true, conflict_checks: true, billing: true },
    highlights: [
      'Up to 15 users',
      'Unlimited matters',
      'Conflict checks',
      'Invoicing & billing',
      '100 GB storage',
    ],
  },
  {
    tier: 'chambers',
    name: 'Chambers',
    label: 'Chambers (Enterprise)',
    description: 'For established chambers that need full control and scale.',
    monthlyPriceCents: 1_800_000, // KES 18,000
    yearlyPriceCents: 18_000_000, // KES 180,000 (2 months free)
    currency: 'KES',
    seats: null,
    matters: null,
    storageBytes: 500 * 1024 * 1024 * 1024,
    features: {
      documents: true,
      conflict_checks: true,
      billing: true,
      custom_roles: true,
      audit_logs: true,
    },
    highlights: [
      'Unlimited users',
      'Custom roles & permissions',
      'Full audit logs',
      '500 GB storage',
    ],
  },
] as const;

export const YEARLY_SAVINGS_LABEL = '2 months free';

/** Plan key for a paid tier + interval, matching the seeded database rows. */
export function planKeyFor(
  tier: Exclude<PlanTier['tier'], 'trial'>,
  interval: BillingInterval,
): string {
  return `${tier}_${interval === 'month' ? 'monthly' : 'yearly'}`;
}

/** Resolve the display tier for a plan key like "starter_monthly". */
export function tierFromPlanKey(planKey: string | null | undefined): PlanTier['tier'] | null {
  if (!planKey) return null;
  if (planKey === 'trial') return 'trial';
  const match = planKey.match(/^(starter|practice|chambers)_(monthly|yearly)$/);
  return match ? (match[1] as PlanTier['tier']) : null;
}

/** Interval encoded in a plan key, if any. */
export function intervalFromPlanKey(
  planKey: string | null | undefined,
): BillingInterval | null {
  if (!planKey) return null;
  if (planKey.endsWith('_monthly')) return 'month';
  if (planKey.endsWith('_yearly')) return 'year';
  return null;
}

/**
 * Format a minor-unit amount as money. KES amounts are shown as whole
 * shillings (no decimals) because the product prices are whole-shilling.
 */
export function formatMoney(
  cents: number,
  currency = 'USD',
  options?: { compact?: boolean },
): string {
  const code = currency.toUpperCase();
  const amount = cents / 100;
  const fractionDigits = code === 'KES' ? 0 : 2;
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: code,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    notation: options?.compact ? 'compact' : 'standard',
  }).format(amount);
}

/** Convenience label like "KES 3,000/month" or "KES 30,000/year". */
export function formatPlanPrice(
  cents: number,
  currency: string,
  interval: BillingInterval,
): string {
  const amount = formatMoney(cents, currency);
  return `${amount}/${interval === 'month' ? 'month' : 'year'}`;
}
