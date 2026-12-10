/**
 * Data access for the practice modules.
 *
 * Every function here goes through the anon/publishable Supabase client, which
 * means row-level security, column grants and triggers are the real
 * authorisation boundary. The renderer never supplies a privileged key and
 * never decides on its own that a mutation is allowed: it only hides controls
 * the server-provided permission set already excludes.
 */

import type {
  ClientKind,
  FirmPermission,
  InvoiceStatus,
  MatterAccessLevel,
  MatterStatus,
  SubscriptionSummary,
  TaskPriority,
  TaskStatus,
} from '@lexflow/shared';
import type {
  AuditLogRow,
  ClientPatch,
  ClientRow,
  ConflictMatch,
  CourtEventPatch,
  CourtEventRow,
  CourtEventWithRelations,
  DocumentFilters,
  DocumentWithRelations,
  FirmMemberPatch,
  FirmMemberWithProfile,
  FirmPatch,
  InviteMemberInput,
  InviteMemberResult,
  InvoiceItemRow,
  InvoiceRow,
  InvoiceWithRelations,
  MatterMemberRow,
  MatterMemberWithProfile,
  MatterPatch,
  MatterRow,
  MatterWithRelations,
  MembershipRow,
  NewClientInput,
  NewCourtEventInput,
  NewInvoiceInput,
  NewMatterInput,
  NewMatterMemberInput,
  NewTaskInput,
  NewTimeEntryInput,
  PaymentRow,
  PlanRow,
  ProfilePatch,
  ProfileRow,
  RecordPaymentInput,
  RecordPaymentResult,
  RoleRow,
  TaskPatch,
  TaskRow,
  TaskWithRelations,
  TimeEntryFilters,
  TimeEntryPatch,
  TimeEntryRow,
  TimeEntryWithRelations,
} from './database';
import { supabase } from './supabase';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly scope?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function client() {
  if (!supabase) {
    throw new ApiError(
      'Supabase is not configured for this build. Add the project URL and publishable key.',
      'not_configured',
      'client',
    );
  }
  return supabase;
}

interface PostgrestLikeError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

function raise(scope: string, error: PostgrestLikeError | null): never {
  if (error) {
    console.error(`[api:${scope}]`, { code: error.code, message: error.message });
    throw new ApiError(error.message ?? 'The database request failed.', error.code, scope);
  }
  throw new ApiError('The database returned no data.', 'no_data', scope);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`).replace(/[(),]/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Workspace / identity
// ---------------------------------------------------------------------------

export async function fetchMemberships(userId: string): Promise<MembershipRow[]> {
  const { data, error } = await client()
    .from('firm_members')
    .select(
      'firm_id, user_id, role_id, status, title, invited_by, joined_at, created_at, updated_at, roles(id, key, name, level), firms(id, name, slug, billing_email, settings, created_by, created_at, updated_at)',
    )
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: true });

  if (error) raise('memberships', error);
  return (data ?? []) as unknown as MembershipRow[];
}

export async function fetchFirmMembers(firmId: string): Promise<FirmMemberWithProfile[]> {
  const { data, error } = await client()
    .from('firm_members')
    .select(
      'firm_id, user_id, role_id, status, title, invited_by, joined_at, created_at, updated_at, roles(id, key, name, level), profiles!firm_members_user_id_fkey(id, full_name, avatar_url)',
    )
    .eq('firm_id', firmId)
    .order('created_at', { ascending: true });

  if (error) raise('firm-members', error);
  return (data ?? []) as unknown as FirmMemberWithProfile[];
}

export async function fetchRolePermissions(roleId: string): Promise<FirmPermission[]> {
  const { data, error } = await client()
    .from('role_permissions')
    .select('permission_key')
    .eq('role_id', roleId);

  if (error) raise('role-permissions', error);
  return ((data ?? []) as Array<{ permission_key: string }>).map(
    (row) => row.permission_key as FirmPermission,
  );
}

export async function fetchSubscriptionSummary(firmId: string): Promise<SubscriptionSummary> {
  const { data, error } = await client().rpc('firm_subscription_summary', {
    target_firm_id: firmId,
  });
  if (error) raise('subscription-summary', error);
  if (!data || typeof data !== 'object') {
    raise('subscription-summary', null);
  }
  return data as unknown as SubscriptionSummary;
}

export async function fetchPlans(): Promise<PlanRow[]> {
  const { data, error } = await client()
    .from('plans')
    .select('id, key, name, description, price_cents, currency, billing_interval, features, active')
    .eq('active', true)
    .order('price_cents', { ascending: true });
  if (error) raise('plans', error);
  return (data ?? []) as unknown as PlanRow[];
}

export async function fetchRoles(): Promise<Array<Pick<RoleRow, 'id' | 'key' | 'name' | 'level'>>> {
  const { data, error } = await client()
    .from('roles')
    .select('id, key, name, level')
    .order('level', { ascending: false });
  if (error) raise('roles', error);
  return (data ?? []) as unknown as Array<Pick<RoleRow, 'id' | 'key' | 'name' | 'level'>>;
}

export async function fetchOwnProfile(userId: string): Promise<ProfileRow> {  const { data, error } = await client()
    .from('profiles')
    .select('id, full_name, avatar_url, timezone, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) raise('profile', error);
  if (!data) {
    // A profile is created by the auth trigger. A missing row means the
    // session is stale; surface it instead of inventing a placeholder.
    raise('profile', { message: 'Your profile could not be loaded.', code: 'not_found' });
  }
  return data as unknown as ProfileRow;
}

export async function updateProfile(
  userId: string,
  patch: ProfilePatch,
): Promise<ProfileRow> {
  const { data, error } = await client()
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select()
    .single();
  if (error) raise('profile-update', error);
  return data as unknown as ProfileRow;
}

export async function updateFirm(firmId: string, patch: FirmPatch): Promise<void> {
  const { error } = await client().from('firms').update(patch).eq('id', firmId);
  if (error) raise('firm-update', error);
}

export async function updateFirmMember(
  firmId: string,
  userId: string,
  patch: FirmMemberPatch,
): Promise<void> {
  const { error } = await client()
    .from('firm_members')
    .update(patch)
    .eq('firm_id', firmId)
    .eq('user_id', userId);
  if (error) raise('firm-member-update', error);
}

export async function removeFirmMember(firmId: string, userId: string): Promise<void> {
  const { error } = await client()
    .from('firm_members')
    .delete()
    .eq('firm_id', firmId)
    .eq('user_id', userId);
  if (error) raise('firm-member-delete', error);
}

/** Creates a firm for the signed-in user via a SECURITY DEFINER RPC.
 *  The RPC validates auth.uid(), provisions owner membership, and avoids the
 *  INSERT ... RETURNING RLS edge case on the firms table. */
export async function createFirm(name: string): Promise<{ id: string; name: string }> {
  const { data, error } = await client().rpc('create_firm', {
    p_name: name.trim(),
  });
  if (error) raise('firm-create', error);
  const row = data as unknown as { id?: unknown; name?: unknown } | null;
  if (!row || typeof row.id !== 'string' || typeof row.name !== 'string') {
    raise('firm-create', { message: 'The firm was created but no firm record was returned.' });
  }
  return { id: row.id, name: row.name };
}

export async function inviteMember(
  input: InviteMemberInput & { firmId: string },
): Promise<InviteMemberResult> {
  return invokeFunction<InviteMemberResult>('invite-user', {
    firmId: input.firmId,
    email: input.email.trim(),
    role: input.role,
    fullName: input.fullName?.trim() || null,
    title: input.title?.trim() || null,
  });
}

// ---------------------------------------------------------------------------
// Time capture
// ---------------------------------------------------------------------------

export async function listTimeEntries(
  firmId: string,
  filters: TimeEntryFilters = {},
): Promise<TimeEntryWithRelations[]> {
  let query = client()
    .from('time_entries')
    .select(
      'id, firm_id, matter_id, user_id, entry_date, minutes, billable, rate_cents, narrative, status, invoice_id, created_at, updated_at, matters(id, title, matter_number)',
    )
    .eq('firm_id', firmId)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);

  if (filters.matterId) query = query.eq('matter_id', filters.matterId);
  if (filters.userId) query = query.eq('user_id', filters.userId);
  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
  if (filters.billable !== null && filters.billable !== undefined) {
    query = query.eq('billable', filters.billable);
  }
  if (filters.from) query = query.gte('entry_date', filters.from);
  if (filters.to) query = query.lte('entry_date', filters.to);
  const needle = escapeLike(filters.search ?? '');
  if (needle) query = query.ilike('narrative', `%${needle}%`);

  const { data, error } = await query;
  if (error) raise('time-entries', error);
  return (data ?? []) as unknown as TimeEntryWithRelations[];
}

export async function createTimeEntry(input: NewTimeEntryInput): Promise<TimeEntryRow> {
  const { data, error } = await client()
    .from('time_entries')
    .insert({
      firm_id: input.firmId,
      matter_id: input.matterId,
      user_id: input.userId,
      entry_date: input.entryDate,
      minutes: input.minutes,
      billable: input.billable,
      rate_cents: input.rateCents,
      narrative: input.narrative.trim(),
      status: input.status ?? 'draft',
    })
    .select()
    .single();
  if (error) raise('time-entry-create', error);
  return data as unknown as TimeEntryRow;
}

export async function updateTimeEntry(
  entryId: string,
  patch: TimeEntryPatch,
): Promise<TimeEntryRow> {
  const { data, error } = await client()
    .from('time_entries')
    .update(patch)
    .eq('id', entryId)
    .select()
    .single();
  if (error) raise('time-entry-update', error);
  return data as unknown as TimeEntryRow;
}

export async function deleteTimeEntry(entryId: string): Promise<void> {
  const { error } = await client().from('time_entries').delete().eq('id', entryId);
  if (error) raise('time-entry-delete', error);
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export async function listClients(
  firmId: string,
  search = '',
  kind: ClientKind | 'all' = 'all',
): Promise<ClientRow[]> {
  let query = client()
    .from('clients')
    .select('*')
    .eq('firm_id', firmId)
    .order('name', { ascending: true })
    .limit(300);

  if (kind !== 'all') {
    query = query.eq('kind', kind);
  }
  const needle = escapeLike(search);
  if (needle) {
    query = query.or(
      `name.ilike.%${needle}%,email.ilike.%${needle}%,phone.ilike.%${needle}%`,
    );
  }

  const { data, error } = await query;
  if (error) raise('clients', error);
  return (data ?? []) as unknown as ClientRow[];
}

export async function getClient(clientId: string): Promise<ClientRow> {
  const { data, error } = await client()
    .from('clients')
    .select('*')
    .eq('id', clientId)
    .maybeSingle();
  if (error) raise('client', error);
  if (!data) raise('client', { message: 'Client not found or not visible to you.', code: 'not_found' });
  return data as unknown as ClientRow;
}

export async function createClient(input: NewClientInput): Promise<ClientRow> {
  const { data, error } = await client()
    .from('clients')
    .insert({
      firm_id: input.firmId,
      name: input.name.trim(),
      kind: input.kind,
      email: input.email?.trim() || null,
      phone: input.phone?.trim() || null,
      address: input.address ?? {},
      notes: input.notes?.trim() || null,
    })
    .select()
    .single();
  if (error) raise('client-create', error);
  return data as unknown as ClientRow;
}

export async function updateClient(clientId: string, patch: ClientPatch): Promise<ClientRow> {
  const { data, error } = await client()
    .from('clients')
    .update(patch)
    .eq('id', clientId)
    .select()
    .single();
  if (error) raise('client-update', error);
  return data as unknown as ClientRow;
}

export async function deleteClient(clientId: string): Promise<void> {
  const { error } = await client().from('clients').delete().eq('id', clientId);
  if (error) raise('client-delete', error);
}

/** Membership-gated conflict search across every client and matter in a firm. */
export async function conflictCheck(firmId: string, needle: string): Promise<ConflictMatch[]> {
  const term = needle.trim();
  if (term.length < 2) return [];
  const { data, error } = await client().rpc('conflict_check', {
    target_firm_id: firmId,
    needle: term,
  });
  if (error) raise('conflict-check', error);

  return ((data ?? []) as Array<{
    client_id: string;
    client_name: string;
    client_kind: ClientKind;
    matter_id: string | null;
    matter_number: string | null;
    matter_title: string | null;
    matter_status: MatterStatus | null;
  }>).map((row) => ({
    clientId: row.client_id,
    clientName: row.client_name,
    clientKind: row.client_kind,
    matterId: row.matter_id,
    matterNumber: row.matter_number,
    matterTitle: row.matter_title,
    matterStatus: row.matter_status,
  }));
}

// ---------------------------------------------------------------------------
// Matters
// ---------------------------------------------------------------------------

export interface MatterFilters {
  status?: MatterStatus | 'all';
  clientId?: string | null;
  search?: string;
}

export async function listMatters(
  firmId: string,
  filters: MatterFilters = {},
): Promise<MatterWithRelations[]> {
  let query = client()
    .from('matters')
    .select(
      'id, firm_id, client_id, matter_number, title, practice_area, status, opened_on, closed_on, responsible_user_id, created_by, created_at, updated_at, clients(id, name, kind)',
    )
    .eq('firm_id', firmId)
    .order('updated_at', { ascending: false })
    .limit(400);

  if (filters.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }
  if (filters.clientId) {
    query = query.eq('client_id', filters.clientId);
  }
  const needle = escapeLike(filters.search ?? '');
  if (needle) {
    query = query.or(`title.ilike.%${needle}%,matter_number.ilike.%${needle}%`);
  }

  const { data, error } = await query;
  if (error) raise('matters', error);
  return (data ?? []) as unknown as MatterWithRelations[];
}

export async function getMatter(matterId: string): Promise<MatterWithRelations> {
  const { data, error } = await client()
    .from('matters')
    .select(
      'id, firm_id, client_id, matter_number, title, practice_area, status, opened_on, closed_on, responsible_user_id, created_by, created_at, updated_at, clients(id, name, kind)',
    )
    .eq('id', matterId)
    .maybeSingle();
  if (error) raise('matter', error);
  if (!data) raise('matter', { message: 'Matter not found or not visible to you.', code: 'not_found' });
  return data as unknown as MatterWithRelations;
}

export async function createMatter(input: NewMatterInput): Promise<MatterRow> {
  const id = crypto.randomUUID();
  // Insert with return=minimal so `matters_add_creator` runs before `matters_select_accessible`
  // is evaluated (roles without `matters.read_all` rely on the creator membership row).
  const { error } = await client()
    .from('matters')
    .insert({
      id,
      firm_id: input.firmId,
      client_id: input.clientId,
      matter_number: input.matterNumber.trim(),
      title: input.title.trim(),
      practice_area: input.practiceArea?.trim() || null,
      status: input.status ?? 'open',
      opened_on: input.openedOn ?? new Date().toISOString().slice(0, 10),
      responsible_user_id: input.responsibleUserId ?? null,
    });
  if (error) raise('matter-create', error);
  return getMatter(id);
}

export async function updateMatter(matterId: string, patch: MatterPatch): Promise<MatterRow> {
  const { data, error } = await client()
    .from('matters')
    .update(patch)
    .eq('id', matterId)
    .select()
    .single();
  if (error) raise('matter-update', error);
  return data as unknown as MatterRow;
}

export async function fetchMatterMembers(matterId: string): Promise<MatterMemberWithProfile[]> {
  const { data, error } = await client()
    .from('matter_members')
    .select('firm_id, matter_id, user_id, access_level, granted_by, created_at, updated_at')
    .eq('matter_id', matterId)
    .order('created_at', { ascending: true });
  if (error) raise('matter-members', error);
  return (data ?? []) as unknown as MatterMemberWithProfile[];
}

export async function addMatterMember(input: NewMatterMemberInput): Promise<MatterMemberRow> {
  const { data, error } = await client()
    .from('matter_members')
    .insert({
      firm_id: input.firmId,
      matter_id: input.matterId,
      user_id: input.userId,
      access_level: input.accessLevel,
      granted_by: input.grantedBy ?? null,
    })
    .select()
    .single();
  if (error) raise('matter-member-add', error);
  return data as unknown as MatterMemberRow;
}

export async function updateMatterMember(
  matterId: string,
  userId: string,
  accessLevel: MatterAccessLevel,
): Promise<MatterMemberRow> {
  const { data, error } = await client()
    .from('matter_members')
    .update({ access_level: accessLevel })
    .eq('matter_id', matterId)
    .eq('user_id', userId)
    .select()
    .single();
  if (error) raise('matter-member-update', error);
  return data as unknown as MatterMemberRow;
}

export async function removeMatterMember(matterId: string, userId: string): Promise<void> {
  const { error } = await client()
    .from('matter_members')
    .delete()
    .eq('matter_id', matterId)
    .eq('user_id', userId);
  if (error) raise('matter-member-remove', error);
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export interface TaskFilters {
  status?: TaskStatus | 'all';
  assigneeId?: string | null;
  matterId?: string | null;
  search?: string;
}

export async function listTasks(
  firmId: string,
  filters: TaskFilters = {},
): Promise<TaskWithRelations[]> {
  let query = client()
    .from('tasks')
    .select(
      'id, firm_id, matter_id, title, description, status, priority, assigned_to, created_by, due_at, completed_at, created_at, updated_at, matters(id, title, matter_number)',
    )
    .eq('firm_id', firmId)
    .order('due_at', { ascending: true, nullsFirst: false })
    .limit(500);

  if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
  if (filters.assigneeId) query = query.eq('assigned_to', filters.assigneeId);
  if (filters.matterId) query = query.eq('matter_id', filters.matterId);
  const needle = escapeLike(filters.search ?? '');
  if (needle) query = query.or(`title.ilike.%${needle}%,description.ilike.%${needle}%`);

  const { data, error } = await query;
  if (error) raise('tasks', error);
  return (data ?? []) as unknown as TaskWithRelations[];
}

export async function createTask(input: NewTaskInput): Promise<TaskRow> {
  const { data, error } = await client()
    .from('tasks')
    .insert({
      firm_id: input.firmId,
      matter_id: input.matterId ?? null,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      status: input.status ?? 'todo',
      priority: input.priority ?? 'normal',
      assigned_to: input.assignedTo ?? null,
      due_at: input.dueAt ?? null,
    })
    .select()
    .single();
  if (error) raise('task-create', error);
  return data as unknown as TaskRow;
}

export async function updateTask(taskId: string, patch: TaskPatch): Promise<TaskRow> {
  const payload: TaskPatch & { completed_at?: string | null } = { ...patch };
  if (patch.status === 'done') payload.completed_at = new Date().toISOString();
  if (patch.status && patch.status !== 'done') payload.completed_at = null;

  const { data, error } = await client()
    .from('tasks')
    .update(payload)
    .eq('id', taskId)
    .select()
    .single();
  if (error) raise('task-update', error);
  return data as unknown as TaskRow;
}

export async function deleteTask(taskId: string): Promise<void> {
  const { error } = await client().from('tasks').delete().eq('id', taskId);
  if (error) raise('task-delete', error);
}

// ---------------------------------------------------------------------------
// Court events
// ---------------------------------------------------------------------------

export interface CourtEventFilters {
  from?: string;
  to?: string;
  matterId?: string | null;
}

export async function listCourtEvents(
  firmId: string,
  filters: CourtEventFilters = {},
): Promise<CourtEventWithRelations[]> {
  let query = client()
    .from('court_events')
    .select(
      'id, firm_id, matter_id, title, event_type, starts_at, ends_at, location, judge, notes, created_by, created_at, updated_at, matters(id, title, matter_number)',
    )
    .eq('firm_id', firmId)
    .order('starts_at', { ascending: true })
    .limit(500);

  if (filters.from) query = query.gte('starts_at', filters.from);
  if (filters.to) query = query.lte('starts_at', filters.to);
  if (filters.matterId) query = query.eq('matter_id', filters.matterId);

  const { data, error } = await query;
  if (error) raise('court-events', error);
  return (data ?? []) as unknown as CourtEventWithRelations[];
}

export async function createCourtEvent(input: NewCourtEventInput): Promise<CourtEventRow> {
  const { data, error } = await client()
    .from('court_events')
    .insert({
      firm_id: input.firmId,
      matter_id: input.matterId,
      title: input.title.trim(),
      event_type: input.eventType,
      starts_at: input.startsAt,
      ends_at: input.endsAt ?? null,
      location: input.location?.trim() || null,
      judge: input.judge?.trim() || null,
      notes: input.notes?.trim() || null,
    })
    .select()
    .single();
  if (error) raise('court-event-create', error);
  return data as unknown as CourtEventRow;
}

export async function updateCourtEvent(
  eventId: string,
  patch: CourtEventPatch,
): Promise<CourtEventRow> {
  const { data, error } = await client()
    .from('court_events')
    .update(patch)
    .eq('id', eventId)
    .select()
    .single();
  if (error) raise('court-event-update', error);
  return data as unknown as CourtEventRow;
}

export async function deleteCourtEvent(eventId: string): Promise<void> {
  const { error } = await client().from('court_events').delete().eq('id', eventId);
  if (error) raise('court-event-delete', error);
}

// ---------------------------------------------------------------------------
// Documents (metadata reads; bytes go through the document-links function)
// ---------------------------------------------------------------------------

export async function listDocuments(
  firmId: string,
  filters: DocumentFilters = {},
): Promise<DocumentWithRelations[]> {
  let query = client()
    .from('documents')
    .select(
      'id, firm_id, matter_id, uploaded_by, file_name, storage_bucket, storage_path, mime_type, size_bytes, checksum, visibility, created_at, updated_at, matters(id, title, matter_number)',
    )
    .eq('firm_id', firmId)
    .order('created_at', { ascending: false })
    .limit(500);

  if (filters.matterId !== undefined) {
    if (filters.matterId === null) query = query.is('matter_id', null);
    else query = query.eq('matter_id', filters.matterId);
  }
  if (filters.visibility) query = query.eq('visibility', filters.visibility);
  const needle = escapeLike(filters.search ?? '');
  if (needle) query = query.ilike('file_name', `%${needle}%`);

  const { data, error } = await query;
  if (error) raise('documents', error);
  return (data ?? []) as unknown as DocumentWithRelations[];
}

export async function deleteDocumentMetadata(documentId: string): Promise<void> {
  // Remove the storage object first while the documents row still exists so
  // storage RLS (`can_manage_document_object`) can authorize the deletion.
  const { data: doc, error: lookupError } = await client()
    .from('documents')
    .select('id, storage_bucket, storage_path')
    .eq('id', documentId)
    .maybeSingle();
  if (lookupError) raise('document-lookup', lookupError);

  if (doc && doc.storage_bucket && doc.storage_path) {
    const { error: storageError } = await client()
      .storage
      .from(doc.storage_bucket as string)
      .remove([doc.storage_path as string]);
    if (storageError) {
      throw new ApiError(
        storageError.message || 'Could not remove the document file from storage.',
        'storage_error',
        'document-delete',
      );
    }
  }

  const { error } = await client().from('documents').delete().eq('id', documentId);
  if (error) raise('document-delete', error);
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export async function listInvoices(firmId: string): Promise<InvoiceWithRelations[]> {
  const { data, error } = await client()
    .from('invoices')
    .select(
      'id, firm_id, matter_id, number, status, issued_on, due_on, subtotal_cents, tax_cents, total_cents, currency, notes, stripe_checkout_session_id, paid_at, created_by, created_at, updated_at, matters(id, title, matter_number), invoice_items(*), payments(*)',
    )
    .eq('firm_id', firmId)
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) raise('invoices', error);
  return (data ?? []) as unknown as InvoiceWithRelations[];
}

export async function getInvoice(invoiceId: string): Promise<InvoiceWithRelations> {
  const { data, error } = await client()
    .from('invoices')
    .select(
      'id, firm_id, matter_id, number, status, issued_on, due_on, subtotal_cents, tax_cents, total_cents, currency, notes, stripe_checkout_session_id, paid_at, created_by, created_at, updated_at, matters(id, title, matter_number), invoice_items(*), payments(*)',
    )
    .eq('id', invoiceId)
    .maybeSingle();
  if (error) raise('invoice', error);
  if (!data) raise('invoice', { message: 'Invoice not found or not visible to you.', code: 'not_found' });
  return data as unknown as InvoiceWithRelations;
}

function invoiceItemPayloads(firmId: string, invoiceId: string, input: NewInvoiceInput) {
  return input.items.map((item, index) => ({
    firm_id: firmId,
    invoice_id: invoiceId,
    description: item.description.trim(),
    quantity: item.quantity,
    unit_amount_cents: item.unitAmountCents,
    amount_cents: Math.round(item.quantity * item.unitAmountCents),
    sort_order: index,
  }));
}

export async function createInvoice(input: NewInvoiceInput): Promise<InvoiceRow> {
  const subtotal = input.items.reduce(
    (total, item) => total + Math.round(item.quantity * item.unitAmountCents),
    0,
  );
  const tax = input.taxCents ?? 0;

  const { data: invoice, error } = await client()
    .from('invoices')
    .insert({
      firm_id: input.firmId,
      matter_id: input.matterId,
      number: input.number.trim(),
      status: 'draft',
      issued_on: input.issuedOn ?? new Date().toISOString().slice(0, 10),
      due_on: input.dueOn ?? null,
      subtotal_cents: subtotal,
      tax_cents: tax,
      total_cents: subtotal + tax,
      notes: input.notes?.trim() || null,
    })
    .select()
    .single();

  if (error) raise('invoice-create', error);

  const row = invoice as InvoiceRow;
  if (input.items.length > 0) {
    const { error: itemsError } = await client()
      .from('invoice_items')
      .insert(invoiceItemPayloads(input.firmId, row.id, input));
    if (itemsError) raise('invoice-items-create', itemsError);
  }

  if (input.timeEntryIds && input.timeEntryIds.length > 0) {
    const { error: timeError } = await client()
      .from('time_entries')
      .update({ status: 'billed', invoice_id: row.id })
      .eq('firm_id', input.firmId)
      .in('id', input.timeEntryIds);
    if (timeError) raise('invoice-time-entries', timeError);
  }

  const { data: refreshed, error: refreshError } = await client()
    .from('invoices')
    .select()
    .eq('id', row.id)
    .single();
  if (refreshError) raise('invoice-refresh', refreshError);
  return refreshed as unknown as InvoiceRow;
}

export async function setInvoiceStatus(
  invoiceId: string,
  status: Exclude<InvoiceStatus, 'paid'>,
): Promise<InvoiceRow> {
  const { data, error } = await client()
    .from('invoices')
    .update({ status })
    .eq('id', invoiceId)
    .select()
    .single();
  if (error) raise('invoice-status', error);
  return data as unknown as InvoiceRow;
}

export async function deleteDraftInvoice(invoiceId: string): Promise<void> {
  const { error } = await client()
    .from('invoices')
    .delete()
    .eq('id', invoiceId)
    .eq('status', 'draft');
  if (error) raise('invoice-delete', error);
}

export async function listPayments(firmId: string): Promise<PaymentRow[]> {
  const { data, error } = await client()
    .from('payments')
    .select(
      'id, firm_id, invoice_id, subscription_id, amount_cents, currency, status, provider, provider_payment_id, description, paid_at, created_by, created_at, updated_at',
    )
    .eq('firm_id', firmId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) raise('payments', error);
  return (data ?? []) as unknown as PaymentRow[];
}

export async function listAuditLogs(firmId: string, limit = 50): Promise<AuditLogRow[]> {
  const { data, error } = await client()
    .from('audit_logs')
    .select('id, firm_id, actor_id, action, entity_type, entity_id, metadata, created_at')
    .eq('firm_id', firmId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) raise('audit-logs', error);
  return (data ?? []) as unknown as AuditLogRow[];
}

async function invokeFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await client().functions.invoke(name, { body });

  if (error) {
    let message = `The ${name} service could not be reached.`;
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const parsed = (await context.json()) as { error?: unknown };
        if (typeof parsed.error === 'string' && parsed.error.length > 0) {
          message = parsed.error;
        }
      } catch {
        // Non-JSON error body.
      }
    }
    throw new ApiError(message, 'function_error', name);
  }

  if (!data || typeof data !== 'object') {
    throw new ApiError(`The ${name} service returned an unexpected response.`, 'bad_response', name);
  }
  return data as unknown as T;
}

export function recordPayment(input: RecordPaymentInput): Promise<RecordPaymentResult> {
  return invokeFunction<RecordPaymentResult>('record-payment', {
    invoiceId: input.invoiceId,
    amountCents: input.amountCents,
    method: input.method,
    reference: input.reference ?? null,
    paidAt: input.paidAt ?? null,
    idempotencyKey: input.idempotencyKey ?? null,
  });
}

export function startInvoiceCheckout(invoiceId: string): Promise<{ url: string }> {
  return invokeFunction<{ url: string }>('create-checkout-session', { invoiceId });
}

export function startSubscriptionCheckout(input: {
  planId: string;
  interval: 'month' | 'year';
  currency: string;
  idempotencyKey?: string;
}): Promise<{ url: string }> {
  return invokeFunction<{ url: string }>('create-checkout-session', {
    kind: 'subscription',
    planId: input.planId,
    interval: input.interval,
    currency: input.currency,
    idempotencyKey: input.idempotencyKey ?? null,
  });
}

export interface InvoiceTotals {
  paidCents: number;
  remainingCents: number;
}

export function invoiceTotals(invoice: Pick<InvoiceRow, 'total_cents'>, payments: PaymentRow[]): InvoiceTotals {
  const paidCents = payments
    .filter((payment) => payment.status === 'succeeded')
    .reduce((total, payment) => total + payment.amount_cents, 0);
  return {
    paidCents,
    remainingCents: Math.max(invoice.total_cents - paidCents, 0),
  };
}

export function emptyInvoiceItem(): InvoiceItemRow {
  return {
    id: 'draft',
    firm_id: '',
    invoice_id: '',
    description: '',
    quantity: 1,
    unit_amount_cents: 0,
    amount_cents: 0,
    sort_order: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export type { TaskStatus, TaskPriority };
