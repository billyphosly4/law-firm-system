/**
 * Hand-written row types for the tables the renderer touches.
 *
 * The Supabase client in this app is deliberately untyped at the transport
 * layer (no generated `database.types.ts` is checked in). Queries in `api.ts`
 * cast to these interfaces so the UI never works with `any`. Keep this file in
 * sync with `supabase/migrations` when a column changes.
 */

import type {
  ClientKind,
  InvoiceStatus,
  MatterAccessLevel,
  MatterStatus,
  MemberRole,
  MemberStatus,
  PaymentStatus,
  SubscriptionState,
  TaskPriority,
  TaskStatus,
  TimeEntryStatus,
  DocumentVisibility,
} from '@lexflow/shared';

export interface ProfileRow {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  timezone: string;
  created_at: string;
  updated_at: string;
}

export interface FirmRow {
  id: string;
  name: string;
  slug: string | null;
  billing_email: string | null;
  settings: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RoleRow {
  id: string;
  key: MemberRole;
  name: string;
  level: number;
}

export interface FirmMemberRow {
  firm_id: string;
  user_id: string;
  role_id: string;
  status: MemberStatus;
  title: string | null;
  invited_by: string | null;
  joined_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MembershipRow extends FirmMemberRow {
  roles: Pick<RoleRow, 'id' | 'key' | 'name' | 'level'> | null;
  firms: FirmRow | null;
}

export interface FirmMemberWithProfile extends FirmMemberRow {
  roles: Pick<RoleRow, 'id' | 'key' | 'name' | 'level'> | null;
  profiles: Pick<ProfileRow, 'id' | 'full_name' | 'avatar_url'> | null;
}

export interface ClientRow {
  id: string;
  firm_id: string;
  name: string;
  kind: ClientKind;
  email: string | null;
  phone: string | null;
  address: Record<string, unknown>;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MatterRow {
  id: string;
  firm_id: string;
  client_id: string;
  matter_number: string;
  title: string;
  practice_area: string | null;
  status: MatterStatus;
  opened_on: string;
  closed_on: string | null;
  responsible_user_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MatterWithRelations extends MatterRow {
  clients: Pick<ClientRow, 'id' | 'name' | 'kind'> | null;
}

export interface MatterMemberRow {
  firm_id: string;
  matter_id: string;
  user_id: string;
  access_level: MatterAccessLevel;
  granted_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MatterMemberWithProfile extends MatterMemberRow {
  profiles?: Pick<ProfileRow, 'id' | 'full_name' | 'avatar_url'> | null;
  roles?: { key: MemberRole; name: string } | null;
}

export interface DocumentRow {
  id: string;
  firm_id: string;
  matter_id: string | null;
  uploaded_by: string | null;
  file_name: string;
  storage_bucket: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  checksum: string | null;
  visibility: DocumentVisibility;
  created_at: string;
  updated_at: string;
}

export interface DocumentWithRelations extends DocumentRow {
  matters: Pick<MatterRow, 'id' | 'title' | 'matter_number'> | null;
}

export interface TaskRow {
  id: string;
  firm_id: string;
  matter_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_to: string | null;
  created_by: string | null;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskWithRelations extends TaskRow {
  matters: Pick<MatterRow, 'id' | 'title' | 'matter_number'> | null;
}

export interface CourtEventRow {
  id: string;
  firm_id: string;
  matter_id: string;
  title: string;
  event_type: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  judge: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CourtEventWithRelations extends CourtEventRow {
  matters: Pick<MatterRow, 'id' | 'title' | 'matter_number'> | null;
}

export interface InvoiceRow {
  id: string;
  firm_id: string;
  matter_id: string;
  number: string;
  status: InvoiceStatus;
  issued_on: string | null;
  due_on: string | null;
  subtotal_cents: number;
  tax_cents: number;
  total_cents: number;
  currency: string;
  notes: string | null;
  stripe_checkout_session_id: string | null;
  paid_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceWithRelations extends InvoiceRow {
  matters: Pick<MatterRow, 'id' | 'title' | 'matter_number'> | null;
  invoice_items: InvoiceItemRow[];
  payments: PaymentRow[];
}

export interface InvoiceItemRow {
  id: string;
  firm_id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit_amount_cents: number;
  amount_cents: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentRow {
  id: string;
  firm_id: string;
  invoice_id: string | null;
  subscription_id: string | null;
  amount_cents: number;
  currency: string;
  status: PaymentStatus;
  provider: string;
  provider_payment_id: string | null;
  description: string | null;
  paid_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  billing_interval: 'month' | 'year';
  features: Record<string, unknown>;
  active: boolean;
}

export interface TimeEntryRow {
  id: string;
  firm_id: string;
  matter_id: string;
  user_id: string;
  entry_date: string;
  minutes: number;
  billable: boolean;
  rate_cents: number;
  narrative: string;
  status: TimeEntryStatus;
  invoice_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimeEntryWithRelations extends TimeEntryRow {
  matters: Pick<MatterRow, 'id' | 'title' | 'matter_number'> | null;
}

export interface SubscriptionRow {
  id: string;
  firm_id: string;
  plan_id: string;
  status: SubscriptionState;
  provider: string;
  provider_subscription_id: string | null;
  seats: number;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRow {
  id: string;
  firm_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ConflictMatch {
  clientId: string;
  clientName: string;
  clientKind: ClientKind;
  matterId: string | null;
  matterNumber: string | null;
  matterTitle: string | null;
  matterStatus: MatterStatus | null;
}

// ---------------------------------------------------------------------------
// Write payloads
// ---------------------------------------------------------------------------

export interface NewClientInput {
  firmId: string;
  name: string;
  kind: ClientKind;
  email?: string | null;
  phone?: string | null;
  address?: Record<string, unknown>;
  notes?: string | null;
}

export type ClientPatch = Partial<
  Pick<ClientRow, 'name' | 'kind' | 'email' | 'phone' | 'address' | 'notes'>
>;

export interface NewMatterInput {
  firmId: string;
  clientId: string;
  matterNumber: string;
  title: string;
  practiceArea?: string | null;
  status?: MatterStatus;
  openedOn?: string;
  responsibleUserId?: string | null;
}

export type MatterPatch = Partial<
  Pick<
    MatterRow,
    'title' | 'practice_area' | 'status' | 'closed_on' | 'responsible_user_id' | 'client_id'
  >
>;

export interface NewMatterMemberInput {
  firmId: string;
  matterId: string;
  userId: string;
  accessLevel: MatterAccessLevel;
  grantedBy?: string | null;
}

export interface NewTaskInput {
  firmId: string;
  matterId?: string | null;
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignedTo?: string | null;
  dueAt?: string | null;
}

export type TaskPatch = Partial<
  Pick<TaskRow, 'title' | 'description' | 'status' | 'priority' | 'assigned_to' | 'due_at'>
>;

export interface NewCourtEventInput {
  firmId: string;
  matterId: string;
  title: string;
  eventType: string;
  startsAt: string;
  endsAt?: string | null;
  location?: string | null;
  judge?: string | null;
  notes?: string | null;
}

export type CourtEventPatch = Partial<
  Pick<CourtEventRow, 'title' | 'event_type' | 'starts_at' | 'ends_at' | 'location' | 'judge' | 'notes'>
>;

export interface NewInvoiceItemInput {
  description: string;
  quantity: number;
  unitAmountCents: number;
}

export interface NewInvoiceInput {
  firmId: string;
  matterId: string;
  number: string;
  issuedOn?: string | null;
  dueOn?: string | null;
  taxCents?: number;
  notes?: string | null;
  items: NewInvoiceItemInput[];
  timeEntryIds?: string[];
}

export interface NewTimeEntryInput {
  firmId: string;
  matterId: string;
  userId: string;
  entryDate: string;
  minutes: number;
  billable: boolean;
  rateCents: number;
  narrative: string;
  status?: TimeEntryStatus;
}

export type TimeEntryPatch = Partial<
  Pick<
    TimeEntryRow,
    'entry_date' | 'minutes' | 'billable' | 'rate_cents' | 'narrative' | 'status' | 'invoice_id'
  >
>;

export interface FirmPatch {
  name?: string;
  billing_email?: string | null;
  settings?: Record<string, unknown>;
}

export interface FirmMemberPatch {
  role_id?: string;
  status?: MemberStatus;
  title?: string | null;
}

export interface ProfilePatch {
  full_name?: string | null;
  timezone?: string;
}

export interface InviteMemberInput {
  email: string;
  role: 'admin' | 'attorney' | 'paralegal' | 'staff';
  fullName?: string | null;
  title?: string | null;
}

export interface InviteMemberResult {
  userId: string;
  email: string;
  firmId: string;
  role: string;
  invited: boolean;
}

export interface RecordPaymentInput {
  invoiceId: string;
  amountCents: number;
  method: 'cash' | 'check' | 'bank_transfer' | 'card_terminal' | 'other';
  reference?: string | null;
  paidAt?: string | null;
  idempotencyKey?: string | null;
}

export interface RecordPaymentResult {
  payment: PaymentRow;
  duplicate: boolean;
  invoiceStatus: InvoiceStatus;
  amountPaidCents: number;
  remainingCents: number;
}

export interface DocumentFilters {
  matterId?: string | null;
  visibility?: DocumentVisibility | null;
  search?: string;
}

export interface TimeEntryFilters {
  matterId?: string | null;
  userId?: string | null;
  status?: TimeEntryStatus | 'all';
  billable?: boolean | null;
  from?: string;
  to?: string;
  search?: string;
}
