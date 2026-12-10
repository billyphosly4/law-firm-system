/**
 * Domain vocabulary shared by the renderer, desktop shell and docs.
 *
 * These unions mirror the PostgreSQL enums exactly. The database remains the
 * source of truth; this module only keeps the TypeScript surface honest.
 */

export const MEMBER_ROLES = ['owner', 'admin', 'attorney', 'paralegal', 'staff'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const MEMBER_STATUSES = ['invited', 'active', 'suspended', 'removed'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export const MATTER_STATUSES = ['open', 'pending', 'closed', 'archived'] as const;
export type MatterStatus = (typeof MATTER_STATUSES)[number];

export const MATTER_ACCESS_LEVELS = ['lead', 'editor', 'viewer'] as const;
export type MatterAccessLevel = (typeof MATTER_ACCESS_LEVELS)[number];

export const CLIENT_KINDS = ['individual', 'company'] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const INVOICE_STATUSES = ['draft', 'sent', 'paid', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const TIME_ENTRY_STATUSES = [
  'draft',
  'submitted',
  'billed',
  'written_off',
] as const;
export type TimeEntryStatus = (typeof TIME_ENTRY_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'refunded',
  'cancelled',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const SUBSCRIPTION_STATES = [
  'trial',
  'active',
  'past_due',
  'grace_period',
  'suspended',
  'cancelled',
  'expired',
] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  attorney: 'Attorney',
  paralegal: 'Paralegal',
  staff: 'Staff',
};

export const MATTER_STATUS_LABELS: Record<MatterStatus, string> = {
  open: 'Open',
  pending: 'Pending',
  closed: 'Closed',
  archived: 'Archived',
};

export const CLIENT_KIND_LABELS: Record<ClientKind, string> = {
  individual: 'Individual',
  company: 'Company',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
  cancelled: 'Cancelled',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  paid: 'Paid',
  void: 'Void',
};

export const TIME_ENTRY_STATUS_LABELS: Record<TimeEntryStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  billed: 'Billed',
  written_off: 'Written off',
};

export const SUBSCRIPTION_STATE_LABELS: Record<SubscriptionState, string> = {
  trial: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  grace_period: 'Grace period',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
  expired: 'Expired',
};

/** Permissions mirrored from `public.permissions` for capability checks. */
export const FIRM_PERMISSIONS = [
  'firm.manage',
  'firm.delete',
  'members.read',
  'members.manage',
  'clients.read',
  'clients.create',
  'clients.update',
  'clients.delete',
  'matters.read_all',
  'matters.create',
  'matters.update_all',
  'matters.update_assigned',
  'matters.manage',
  'matters.delete',
  'documents.read_all',
  'documents.upload',
  'documents.manage',
  'tasks.read_all',
  'tasks.create',
  'tasks.update_assigned',
  'tasks.manage',
  'calendar.read',
  'calendar.manage',
  'billing.read',
  'billing.read_assigned',
  'billing.manage',
  'time.read',
  'time.create',
  'time.manage',
  'audit.read',
  'audit.write',
  'reports.read',
] as const;
export type FirmPermission = (typeof FIRM_PERMISSIONS)[number];

/** Subscription snapshot returned by `public.firm_subscription_summary()`. */
export interface SubscriptionSummary {
  firmId: string;
  subscriptionId: string | null;
  planKey: string | null;
  planName: string | null;
  /** ISO currency code for the attached plan (e.g. "KES"). */
  planCurrency?: string | null;
  /** Plan price in the currency's smallest unit (cents). */
  planPriceCents?: number | null;
  /** Billing interval for the attached plan. */
  planInterval?: 'month' | 'year' | null;
  status: SubscriptionState | 'none';
  entitled: boolean;
  features: Record<string, unknown>;
  limits: {
    seats: number | null;
    storageBytes: number | null;
    /** Max active (non-archived) matters; null means unlimited. */
    matters?: number | null;
  };
  period: {
    start: string | null;
    end: string | null;
  };
  trialEndsAt: string | null;
  graceEndsAt: string | null;
  usage: {
    members: number;
    storageBytes: number;
    documents: number;
    /** Active (non-archived) matters. */
    matters?: number;
  };
}

export type BannerTone = 'info' | 'warning' | 'danger';

export interface SubscriptionBanner {
  tone: BannerTone;
  title: string;
  message: string;
  /** Paid-only actions should be disabled while this is false. */
  allowsPaidActions: boolean;
  ctaLabel: string | null;
}

/**
 * The UI banner is derived from server-provided status, never from the client's
 * own idea of whether the firm has paid. `past_due`, `grace_period` and
 * `suspended` are the states that need an in-app nudge.
 */
export function subscriptionBanner(status: SubscriptionState | 'none'): SubscriptionBanner {
  switch (status) {
    case 'active':
      return {
        tone: 'info',
        title: 'Subscription active',
        message: 'Your plan is current. All included features are available.',
        allowsPaidActions: true,
        ctaLabel: null,
      };
    case 'trial':
      return {
        tone: 'info',
        title: 'Trial in progress',
        message: 'Your trial is active. Add a payment method before it ends to avoid interruption.',
        allowsPaidActions: true,
        ctaLabel: 'Manage subscription',
      };
    case 'past_due':
      return {
        tone: 'warning',
        title: 'Payment past due',
        message:
          'The latest payment did not clear. Paid actions stay available during the grace window; update billing to avoid suspension.',
        allowsPaidActions: true,
        ctaLabel: 'Update billing',
      };
    case 'grace_period':
      return {
        tone: 'warning',
        title: 'Grace period ending',
        message:
          'We could not collect the latest invoice. Your workspace is in a limited grace window — update billing before it expires.',
        allowsPaidActions: true,
        ctaLabel: 'Update billing',
      };
    case 'suspended':
      return {
        tone: 'danger',
        title: 'Workspace suspended',
        message:
          'Paid features are locked until the balance is settled. Data remains readable to authorised members.',
        allowsPaidActions: false,
        ctaLabel: 'Restore access',
      };
    case 'cancelled':
      return {
        tone: 'danger',
        title: 'Subscription cancelled',
        message:
          'The plan is cancelled. Paid features are locked; reactivate a plan to keep working.',
        allowsPaidActions: false,
        ctaLabel: 'Reactivate',
      };
    case 'expired':
      return {
        tone: 'danger',
        title: 'Subscription expired',
        message:
          'The subscription has ended. Renew a plan to regain paid features and document storage.',
        allowsPaidActions: false,
        ctaLabel: 'Renew plan',
      };
    default:
      return {
        tone: 'warning',
        title: 'No active subscription',
        message:
          'No plan is attached to this firm yet. Choose a plan to unlock documents and billing.',
        allowsPaidActions: false,
        ctaLabel: 'Choose a plan',
      };
  }
}
