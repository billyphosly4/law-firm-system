/**
 * React Query bindings for the practice modules.
 *
 * Reads are always scoped by the active firm and RLS; writes call `api.ts`,
 * which uses the same caller-scoped client. Mutations invalidate the exact
 * caches they affect so lists, detail panes and usage meters stay in sync.
 */

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  ClientKind,
  InvoiceStatus,
  MatterAccessLevel,
  MatterStatus,
  TaskPriority,
  TaskStatus,
  TimeEntryStatus,
} from '@lexflow/shared';
import {
  ApiError,
  addMatterMember,
  conflictCheck,
  createClient as createClientRow,
  createCourtEvent,
  createFirm as createFirmRow,
  createInvoice,
  createMatter,
  createTask,
  createTimeEntry,
  deleteClient as deleteClientRow,
  deleteCourtEvent,
  deleteDocumentMetadata,
  deleteDraftInvoice,
  deleteTask,
  deleteTimeEntry,
  fetchMatterMembers,
  fetchOwnProfile,
  fetchPlans,
  fetchRoles,
  getClient,
  getInvoice,
  getMatter,
  inviteMember,
  invoiceTotals,
  listAuditLogs,
  listClients,
  listCourtEvents,
  listDocuments,
  listInvoices,
  listMatters,
  listPayments,
  listTasks,
  listTimeEntries,
  recordPayment,
  removeMatterMember,
  setInvoiceStatus,
  startInvoiceCheckout,
  startSubscriptionCheckout,
  updateClient,
  updateCourtEvent,
  updateFirm,
  updateFirmMember,
  updateMatter,
  updateMatterMember,
  updateProfile,
  updateTask,
  updateTimeEntry,
  removeFirmMember,
  type CourtEventFilters,
  type MatterFilters,
  type TaskFilters,
} from '../lib/api';
import type {
  AuditLogRow,
  ClientPatch,
  ClientRow,
  ConflictMatch,
  CourtEventPatch,
  CourtEventWithRelations,
  DocumentFilters,
  DocumentWithRelations,
  FirmMemberPatch,
  FirmPatch,
  InviteMemberInput,
  InviteMemberResult,
  InvoiceRow,
  InvoiceWithRelations,
  MatterMemberRow,
  MatterMemberWithProfile,
  MatterPatch,
  MatterRow,
  MatterWithRelations,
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
  TaskPatch,
  TaskRow,
  TaskWithRelations,
  TimeEntryFilters,
  TimeEntryPatch,
  TimeEntryRow,
  TimeEntryWithRelations,
} from '../lib/database';
import { uploadNewDocument, type UploadNewDocumentInput } from '../lib/documents';
import { useWorkspace } from '../lib/workspace';

function noFirm(): never {
  throw new ApiError('No active firm. Select or create a workspace first.', 'no_firm');
}

/** Shared invalidation so every page sees firm/profile changes immediately. */
function useFirmInvalidation(): (firmId: string | null) => void {
  const queryClient = useQueryClient();
  return (firmId) => {
    void queryClient.invalidateQueries({ queryKey: ['memberships'] });
    if (firmId) {
      void queryClient.invalidateQueries({ queryKey: ['firm-members', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['subscription', firmId] });
    }
  };
}

// ---------------------------------------------------------------------------
// Workspace settings
// ---------------------------------------------------------------------------

export function useOwnProfile(userId: string): UseQueryResult<ProfileRow> {
  return useQuery({
    queryKey: ['profile', userId],
    queryFn: () => fetchOwnProfile(userId),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });
}

export function useRoles() {
  return useQuery({
    queryKey: ['roles'],
    queryFn: () => fetchRoles(),
    staleTime: 5 * 60_000,
  });
}

export function usePlans(): UseQueryResult<PlanRow[]> {
  return useQuery({
    queryKey: ['plans'],
    queryFn: () => fetchPlans(),
    staleTime: 5 * 60_000,
  });
}

export function useAuditLogs(limit = 50): UseQueryResult<AuditLogRow[]> {
  const { firmId, can } = useWorkspace();
  return useQuery({
    queryKey: ['audit-logs', firmId, limit],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listAuditLogs(firmId, limit);
    },
    enabled: Boolean(firmId) && can('audit.read'),
    staleTime: 30_000,
  });
}

export function useUpdateProfile(): UseMutationResult<
  ProfileRow,
  Error,
  { userId: string; patch: ProfilePatch }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, patch }) => updateProfile(userId, patch),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['profile', row.id] });
    },
  });
}

export function useUpdateFirm(): UseMutationResult<
  void,
  Error,
  { firmId: string; patch: FirmPatch }
> {
  const invalidate = useFirmInvalidation();
  return useMutation({
    mutationFn: ({ firmId, patch }) => updateFirm(firmId, patch),
    onSuccess: (_result, variables) => invalidate(variables.firmId),
  });
}

export function useCreateFirm(): UseMutationResult<
  { id: string; name: string },
  Error,
  { name: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name }) => createFirmRow(name),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
    },
  });
}

export function useInviteMember(): UseMutationResult<
  InviteMemberResult,
  Error,
  InviteMemberInput
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => {
      if (!firmId) throw noFirm();
      return inviteMember({ ...input, firmId });
    },
    onSuccess: () => {
      if (firmId) {
        void queryClient.invalidateQueries({ queryKey: ['firm-members', firmId] });
        void queryClient.invalidateQueries({ queryKey: ['subscription', firmId] });
      }
    },
  });
}

export function useUpdateFirmMember(): UseMutationResult<
  void,
  Error,
  { firmId: string; userId: string; patch: FirmMemberPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ firmId: targetFirmId, userId, patch }) =>
      updateFirmMember(targetFirmId, userId, patch),
    onSuccess: () => {
      if (firmId) void queryClient.invalidateQueries({ queryKey: ['firm-members', firmId] });
    },
  });
}

export function useRemoveFirmMember(): UseMutationResult<
  void,
  Error,
  { firmId: string; userId: string }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ firmId: targetFirmId, userId }) => removeFirmMember(targetFirmId, userId),
    onSuccess: () => {
      if (firmId) {
        void queryClient.invalidateQueries({ queryKey: ['firm-members', firmId] });
        void queryClient.invalidateQueries({ queryKey: ['subscription', firmId] });
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export function useClients(
  search = '',
  kind: ClientKind | 'all' = 'all',
): UseQueryResult<ClientRow[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['clients', firmId, search, kind],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listClients(firmId, search, kind);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useClient(clientId: string | null): UseQueryResult<ClientRow> {
  return useQuery({
    queryKey: ['client', clientId],
    queryFn: () => {
      if (!clientId) throw new ApiError('Client id is required', 'invalid_request');
      return getClient(clientId);
    },
    enabled: Boolean(clientId),
  });
}

export function useConflictCheck(needle: string): UseQueryResult<ConflictMatch[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['conflict-check', firmId, needle.trim().toLowerCase()],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return conflictCheck(firmId, needle);
    },
    enabled: needle.trim().length >= 2 && Boolean(firmId),
    staleTime: 10_000,
  });
}

export function useCreateClient(): UseMutationResult<ClientRow, Error, NewClientInput> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createClientRow(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients', firmId] });
    },
  });
}

export function useUpdateClient(): UseMutationResult<
  ClientRow,
  Error,
  { clientId: string; patch: ClientPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clientId, patch }) => updateClient(clientId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients', firmId] });
    },
  });
}

export function useDeleteClient(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (clientId) => deleteClientRow(clientId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['matters', firmId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Matters
// ---------------------------------------------------------------------------

export function useMatters(filters: MatterFilters = {}): UseQueryResult<MatterWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['matters', firmId, filters],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listMatters(firmId, filters);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useMatter(matterId: string | null): UseQueryResult<MatterWithRelations> {
  return useQuery({
    queryKey: ['matter', matterId],
    queryFn: () => {
      if (!matterId) throw new ApiError('Matter id is required', 'invalid_request');
      return getMatter(matterId);
    },
    enabled: Boolean(matterId),
  });
}

export function useMatterMembers(
  matterId: string | null,
): UseQueryResult<MatterMemberWithProfile[]> {
  return useQuery({
    queryKey: ['matter-members', matterId],
    queryFn: () => {
      if (!matterId) throw new ApiError('Matter id is required', 'invalid_request');
      return fetchMatterMembers(matterId);
    },
    enabled: Boolean(matterId),
  });
}

export function useCreateMatter(): UseMutationResult<MatterRow, Error, NewMatterInput> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createMatter(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['matters', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['matter'] });
    },
  });
}

export function useUpdateMatter(): UseMutationResult<
  MatterRow,
  Error,
  { matterId: string; patch: MatterPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ matterId, patch }) => updateMatter(matterId, patch),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['matters', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['matter', row.id] });
    },
  });
}

export function useAddMatterMember(): UseMutationResult<
  MatterMemberRow,
  Error,
  NewMatterMemberInput
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => addMatterMember(input),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['matter-members', row.matter_id] });
    },
  });
}

export function useUpdateMatterMember(): UseMutationResult<
  MatterMemberRow,
  Error,
  { matterId: string; userId: string; accessLevel: MatterAccessLevel }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ matterId, userId, accessLevel }) =>
      updateMatterMember(matterId, userId, accessLevel),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['matter-members', row.matter_id] });
    },
  });
}

export function useRemoveMatterMember(): UseMutationResult<
  void,
  Error,
  { matterId: string; userId: string }
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ matterId, userId }) => removeMatterMember(matterId, userId),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['matter-members', variables.matterId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export function useTasks(filters: TaskFilters = {}): UseQueryResult<TaskWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['tasks', firmId, filters],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listTasks(firmId, filters);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useCreateTask(): UseMutationResult<TaskRow, Error, NewTaskInput> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createTask(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', firmId] });
    },
  });
}

export function useUpdateTask(): UseMutationResult<
  TaskRow,
  Error,
  { taskId: string; patch: TaskPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, patch }) => updateTask(taskId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', firmId] });
    },
  });
}

export function useDeleteTask(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId) => deleteTask(taskId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', firmId] });
    },
  });
}

export function useToggleTask(): UseMutationResult<
  TaskRow,
  Error,
  { taskId: string; status: TaskStatus }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, status }) => updateTask(taskId, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks', firmId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Court events
// ---------------------------------------------------------------------------

export function useCourtEvents(
  filters: CourtEventFilters = {},
): UseQueryResult<CourtEventWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['court-events', firmId, filters],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listCourtEvents(firmId, filters);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useCreateCourtEvent(): UseMutationResult<
  Awaited<ReturnType<typeof createCourtEvent>>,
  Error,
  NewCourtEventInput
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createCourtEvent(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['court-events', firmId] });
    },
  });
}

export function useUpdateCourtEvent(): UseMutationResult<
  Awaited<ReturnType<typeof updateCourtEvent>>,
  Error,
  { eventId: string; patch: CourtEventPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, patch }) => updateCourtEvent(eventId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['court-events', firmId] });
    },
  });
}

export function useDeleteCourtEvent(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (eventId) => deleteCourtEvent(eventId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['court-events', firmId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export function useDocuments(
  filters: DocumentFilters = {},
): UseQueryResult<DocumentWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['documents', firmId, filters],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listDocuments(firmId, filters);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useUploadDocument(): UseMutationResult<
  Awaited<ReturnType<typeof uploadNewDocument>>,
  Error,
  UploadNewDocumentInput
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => uploadNewDocument(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['documents', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['subscription', firmId] });
    },
  });
}

export function useDeleteDocument(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (documentId) => deleteDocumentMetadata(documentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['documents', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['subscription', firmId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Time capture
// ---------------------------------------------------------------------------

export function useTimeEntries(
  filters: TimeEntryFilters = {},
): UseQueryResult<TimeEntryWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['time-entries', firmId, filters],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listTimeEntries(firmId, filters);
    },
    enabled: Boolean(firmId),
    placeholderData: keepPreviousData,
  });
}

export function useCreateTimeEntry(): UseMutationResult<
  TimeEntryRow,
  Error,
  NewTimeEntryInput
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createTimeEntry(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['time-entries', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function useUpdateTimeEntry(): UseMutationResult<
  TimeEntryRow,
  Error,
  { entryId: string; patch: TimeEntryPatch }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entryId, patch }) => updateTimeEntry(entryId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['time-entries', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function useDeleteTimeEntry(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId) => deleteTimeEntry(entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['time-entries', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------

export function useInvoices(): UseQueryResult<InvoiceWithRelations[]> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['invoices', firmId],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listInvoices(firmId);
    },
    enabled: Boolean(firmId),
  });
}

export function useInvoice(invoiceId: string | null): UseQueryResult<InvoiceWithRelations> {
  return useQuery({
    queryKey: ['invoice', invoiceId],
    queryFn: () => {
      if (!invoiceId) throw new ApiError('Invoice id is required', 'invalid_request');
      return getInvoice(invoiceId);
    },
    enabled: Boolean(invoiceId),
  });
}

export function useCreateInvoice(): UseMutationResult<InvoiceRow, Error, NewInvoiceInput> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => createInvoice(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['time-entries', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function useSetInvoiceStatus(): UseMutationResult<
  InvoiceRow,
  Error,
  { invoiceId: string; status: Exclude<InvoiceStatus, 'paid'> }
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ invoiceId, status }) => setInvoiceStatus(invoiceId, status),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['invoice', row.id] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function useDeleteDraftInvoice(): UseMutationResult<void, Error, string> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invoiceId) => deleteDraftInvoice(invoiceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['time-entries', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function usePayments(): UseQueryResult<PaymentRow[]> {
  const { firmId, can } = useWorkspace();
  return useQuery({
    queryKey: ['payments', firmId],
    queryFn: () => {
      if (!firmId) throw noFirm();
      return listPayments(firmId);
    },
    enabled: Boolean(firmId) && (can('billing.read') || can('billing.read_assigned')),
  });
}

export function useRecordPayment(): UseMutationResult<
  RecordPaymentResult,
  Error,
  RecordPaymentInput
> {
  const { firmId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input) => recordPayment(input),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['invoices', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['invoice', variables.invoiceId] });
      void queryClient.invalidateQueries({ queryKey: ['payments', firmId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary', firmId] });
    },
  });
}

export function useStartCheckout(): UseMutationResult<{ url: string }, Error, string> {
  return useMutation({
    mutationFn: (invoiceId) => startInvoiceCheckout(invoiceId),
  });
}

export function useStartSubscriptionCheckout(): UseMutationResult<
  { url: string },
  Error,
  { planId: string; interval: 'month' | 'year'; currency: string; idempotencyKey?: string }
> {
  return useMutation({
    mutationFn: (input) => startSubscriptionCheckout(input),
  });
}

// ---------------------------------------------------------------------------
// Dashboard summaries
// ---------------------------------------------------------------------------

export interface DashboardSummary {
  clients: number;
  openMatters: number;
  openTasks: number;
  overdueTasks: number;
  upcomingEvents: number;
  unbilledMinutes: number;
  unbilledCents: number;
  outstandingCents: number;
  currency: string;
}

export function useDashboardSummary(): UseQueryResult<DashboardSummary> {
  const { firmId } = useWorkspace();
  return useQuery({
    queryKey: ['dashboard-summary', firmId],
    queryFn: async () => {
      if (!firmId) throw noFirm();

      const now = new Date();
      const [clients, matters, tasks, events, invoices, timeEntries] = await Promise.all([
        listClients(firmId),
        listMatters(firmId),
        listTasks(firmId),
        listCourtEvents(firmId, { from: now.toISOString() }),
        listInvoices(firmId),
        listTimeEntries(firmId),
      ]);

      const outstanding = invoices
        .filter((invoice) => invoice.status === 'sent' || invoice.status === 'draft')
        .reduce(
          (total, invoice) => total + invoiceTotals(invoice, invoice.payments).remainingCents,
          0,
        );

      const unbilled = timeEntries.filter(
        (entry) =>
          entry.billable && (entry.status === 'draft' || entry.status === 'submitted'),
      );

      return {
        clients: clients.length,
        openMatters: matters.filter((matter) => matter.status === 'open').length,
        openTasks: tasks.filter(
          (task) => task.status !== 'done' && task.status !== 'cancelled',
        ).length,
        overdueTasks: tasks.filter(
          (task) =>
            task.status !== 'done' &&
            task.status !== 'cancelled' &&
            task.due_at !== null &&
            new Date(task.due_at).getTime() < now.getTime(),
        ).length,
        upcomingEvents: events.length,
        unbilledMinutes: unbilled.reduce((total, entry) => total + entry.minutes, 0),
        unbilledCents: unbilled.reduce(
          (total, entry) => total + Math.round((entry.minutes / 60) * entry.rate_cents),
          0,
        ),
        outstandingCents: outstanding,
        currency: invoices[0]?.currency ?? 'USD',
      } satisfies DashboardSummary;
    },
    enabled: Boolean(firmId),
  });
}

export function useMatterInvoices(matterId: string | null): InvoiceWithRelations[] {
  const query = useInvoices();
  return (query.data ?? []).filter((invoice) => invoice.matter_id === matterId);
}

export type { TaskStatus, TaskPriority, MatterStatus, TimeEntryStatus };
