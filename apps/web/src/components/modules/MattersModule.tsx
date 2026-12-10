import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  MATTER_ACCESS_LEVELS,
  MATTER_STATUSES,
  MATTER_STATUS_LABELS,
  TIME_ENTRY_STATUS_LABELS,
  type MatterAccessLevel,
  type MatterStatus,
} from '@lexflow/shared';
import {
  useAddMatterMember,
  useClient,
  useClients,
  useCourtEvents,
  useCreateMatter,
  useMatter,
  useMatterInvoices,
  useMatterMembers,
  useMatters,
  useRemoveMatterMember,
  useTasks,
  useTimeEntries,
  useToggleTask,
  useUpdateMatter,
  useUpdateMatterMember,
} from '../../hooks/usePractice';
import { invoiceTotals } from '../../lib/api';
import type {
  CourtEventWithRelations,
  MatterWithRelations,
  TaskWithRelations,
} from '../../lib/database';
import {
  formatCurrency,
  formatDate,
  messageForError,
  relativeTime,
  toDateInput,
} from '../../lib/format';
import { useWorkspace } from '../../lib/workspace';
import { Icon } from '../Icon';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  SectionHeader,
  Select,
  Tabs,
  TextInput,
} from '../ui';
import { CourtEventFormModal } from './CalendarModule';
import { ConflictCheckPanel } from './ConflictCheck';
import { DocumentPanel } from './DocumentPanel';
import { TaskFormModal } from './TasksModule';
import {
  EventTypeBadge,
  InvoiceStatusBadge,
  MatterStatusBadge,
  TaskPriorityBadge,
  TaskStatusBadge,
} from './shared';

type MatterTab = 'overview' | 'tasks' | 'calendar' | 'documents' | 'billing';
type StatusFilter = MatterStatus | 'all';

export function MattersModule({
  selectedMatterId,
  onSelectMatter,
}: {
  selectedMatterId: string | null;
  onSelectMatter: (matterId: string | null) => void;
}) {
  const { can, members } = useWorkspace();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [clientId, setClientId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const clientsQuery = useClients('');
  const mattersQuery = useMatters({ status, clientId: clientId || null, search });

  const clients = clientsQuery.data ?? [];
  const matters = mattersQuery.data ?? [];
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  );

  const defaultNumber = useMemo(() => {
    const year = new Date().getFullYear();
    const max = matters
      .map((matter) => Number.parseInt(matter.matter_number.split('-').pop() ?? '', 10))
      .filter((value) => Number.isFinite(value))
      .reduce((highest, value) => Math.max(highest, value), 0);
    return `${year}-${String(max + 1).padStart(4, '0')}`;
  }, [matters]);

  if (selectedMatterId) {
    return <MatterDetail matterId={selectedMatterId} onBack={() => onSelectMatter(null)} />;
  }

  return (
    <div className="animate-rise space-y-5">
      <Card>
        <SectionHeader
          eyebrow="Matter management"
          title="Every file, one source of truth"
          description="Register matters against a client, track status and keep the working team accountable."
          actions={
            <Button
              onClick={() => setCreateOpen(true)}
              disabled={!can('matters.create')}
              title={can('matters.create') ? undefined : 'Your role cannot create matters'}
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              New matter
            </Button>
          }
        />

        <div className="grid gap-2 border-b border-white/5 px-5 py-3 sm:grid-cols-3">
          <label className="relative">
            <span className="sr-only">Search matters</span>
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
            />
            <TextInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title or reference"
              className="pl-8"
            />
          </label>
          <Select value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="all">All statuses</option>
            {MATTER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {MATTER_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
          <Select value={clientId} onChange={(event) => setClientId(event.target.value)}>
            <option value="">All clients</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </div>

        {mattersQuery.isPending ? (
          <LoadingBlock label="Loading matters…" />
        ) : mattersQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(mattersQuery.error)}
              onRetry={() => void mattersQuery.refetch()}
            />
          </div>
        ) : matters.length === 0 ? (
          <EmptyState
            icon="matters"
            title={search || status !== 'all' || clientId ? 'No matters match the filters' : 'No matters yet'}
            message="Register a matter against an existing client to start adding tasks, events and documents."
            action={
              can('matters.create') ? (
                <Button onClick={() => setCreateOpen(true)}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  New matter
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.14em] text-ink-500">
                  <th className="px-5 py-2.5 font-medium">Matter</th>
                  <th className="px-3 py-2.5 font-medium">Client</th>
                  <th className="px-3 py-2.5 font-medium">Area</th>
                  <th className="px-3 py-2.5 font-medium">Responsible</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {matters.map((matter) => (
                  <tr
                    key={matter.id}
                    onClick={() => onSelectMatter(matter.id)}
                    className="cursor-pointer transition hover:bg-white/[0.02]"
                  >
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink-100">{matter.title}</p>
                      <p className="font-mono text-[10px] text-ink-500">{matter.matter_number}</p>
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-300">
                      {matter.clients?.name ?? '—'}
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-400">
                      {matter.practice_area ?? '—'}
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-400">
                      {matter.responsible_user_id
                        ? (memberById.get(matter.responsible_user_id)?.profiles?.full_name ??
                          'Member')
                        : 'Unassigned'}
                    </td>
                    <td className="px-3 py-3">
                      <MatterStatusBadge status={matter.status} />
                    </td>
                    <td className="px-5 py-3 text-right text-[11px] text-ink-500">
                      {relativeTime(matter.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <MatterCreateModal
        open={createOpen}
        defaultNumber={defaultNumber}
        clients={clients.map((client) => ({ id: client.id, name: client.name }))}
        onClose={() => setCreateOpen(false)}
        onCreated={(matterId) => {
          setCreateOpen(false);
          onSelectMatter(matterId);
        }}
      />
    </div>
  );
}

function MatterCreateModal({
  open,
  defaultNumber,
  clients,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultNumber: string;
  clients: Array<{ id: string; name: string }>;
  onClose: () => void;
  onCreated: (matterId: string) => void;
}) {
  const { firmId, members } = useWorkspace();
  const createMatter = useCreateMatter();

  const [clientId, setClientId] = useState('');
  const [matterNumber, setMatterNumber] = useState(defaultNumber);
  const [title, setTitle] = useState('');
  const [practiceArea, setPracticeArea] = useState('');
  const [status, setStatus] = useState<MatterStatus>('open');
  const [openedOn, setOpenedOn] = useState(new Date().toISOString().slice(0, 10));
  const [responsibleUserId, setResponsibleUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setClientId(clients[0]?.id ?? '');
    setMatterNumber(defaultNumber);
    setTitle('');
    setPracticeArea('');
    setStatus('open');
    setOpenedOn(new Date().toISOString().slice(0, 10));
    setResponsibleUserId('');
    setError(null);
  }, [open, defaultNumber, clients]);

  const selectedClient = clients.find((client) => client.id === clientId);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!firmId) {
      setError('No active firm.');
      return;
    }
    if (!clientId) {
      setError('Choose a client for this matter.');
      return;
    }
    if (!matterNumber.trim() || !title.trim()) {
      setError('A reference number and matter title are required.');
      return;
    }

    try {
      const matter = await createMatter.mutateAsync({
        firmId,
        clientId,
        matterNumber: matterNumber.trim(),
        title: title.trim(),
        practiceArea: practiceArea.trim() || null,
        status,
        openedOn,
        responsibleUserId: responsibleUserId || null,
      });
      onCreated(matter.id);
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Register a matter"
      description="The creator is auto-granted lead access by a database trigger. Client and firm ids are enforced by composite foreign keys."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={createMatter.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="matter-form" disabled={createMatter.isPending}>
            {createMatter.isPending ? 'Creating…' : 'Create matter'}
          </Button>
        </>
      }
    >
      <form id="matter-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        {error && <ErrorNotice message={error} />}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client" htmlFor="matter-client" required>
            <Select
              id="matter-client"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              required
              disabled={clients.length === 0}
            >
              <option value="">Select a client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reference number" htmlFor="matter-number" required>
            <TextInput
              id="matter-number"
              value={matterNumber}
              onChange={(event) => setMatterNumber(event.target.value)}
              maxLength={80}
              required
            />
          </Field>
        </div>

        <Field label="Matter title" htmlFor="matter-title" required>
          <TextInput
            id="matter-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Series B financing"
            maxLength={300}
            required
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Practice area" htmlFor="matter-area">
            <TextInput
              id="matter-area"
              value={practiceArea}
              onChange={(event) => setPracticeArea(event.target.value)}
              placeholder="Corporate"
            />
          </Field>
          <Field label="Responsible attorney" htmlFor="matter-responsible">
            <Select
              id="matter-responsible"
              value={responsibleUserId}
              onChange={(event) => setResponsibleUserId(event.target.value)}
            >
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.profiles?.full_name ?? 'Unnamed member'}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status" htmlFor="matter-status">
            <Select
              id="matter-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as MatterStatus)}
            >
              {MATTER_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {MATTER_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Opened on" htmlFor="matter-opened">
            <TextInput
              id="matter-opened"
              type="date"
              value={toDateInput(openedOn)}
              onChange={(event) => setOpenedOn(event.target.value)}
            />
          </Field>
        </div>

        <ConflictCheckPanel initialNeedle={selectedClient?.name ?? ''} />
      </form>
    </Modal>
  );
}

function MatterDetail({ matterId, onBack }: { matterId: string; onBack: () => void }) {
  const { can, firmId, members, userId } = useWorkspace();
  const [tab, setTab] = useState<MatterTab>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const [newMemberUserId, setNewMemberUserId] = useState('');
  const [newMemberAccess, setNewMemberAccess] = useState<MatterAccessLevel>('viewer');

  const matterQuery = useMatter(matterId);
  const membersQuery = useMatterMembers(matterId);
  const tasksQuery = useTasks({ matterId });
  const eventsQuery = useCourtEvents({ matterId });
  const timeQuery = useTimeEntries({ matterId });
  const matterInvoices = useMatterInvoices(matterId);
  const clientQuery = useClient(matterQuery.data?.client_id ?? null);
  const toggleTask = useToggleTask();
  const addMatterMember = useAddMatterMember();
  const updateMatterMember = useUpdateMatterMember();
  const removeMatterMember = useRemoveMatterMember();

  const matter = matterQuery.data;
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  );

  if (matterQuery.isPending) return <LoadingBlock label="Loading matter…" />;
  if (matterQuery.error || !matter) {
    return (
      <Card>
        <div className="p-5">
          <ErrorNotice
            message={messageForError(matterQuery.error ?? new Error('Matter unavailable'))}
            onRetry={() => void matterQuery.refetch()}
          />
          <Button variant="secondary" className="mt-3" onClick={onBack}>
            Back to matters
          </Button>
        </div>
      </Card>
    );
  }

  const tasks = tasksQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const matterMembers = membersQuery.data ?? [];
  const matterTime = timeQuery.data ?? [];
  const canViewBilling = can('billing.read') || can('billing.read_assigned');
  const isMatterLead = matterMembers.some(
    (member) => member.user_id === userId && member.access_level === 'lead',
  );
  const canManageTeam =
    can('matters.manage') || (isMatterLead && can('matters.update_assigned'));
  const canGrantLead = can('matters.manage');
  const unassignedFirmMembers = members.filter(
    (firmMember) =>
      firmMember.status === 'active' &&
      !matterMembers.some((matterMember) => matterMember.user_id === firmMember.user_id),
  );
  const linkedClient = clientQuery.data;

  function submitAddMember(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!firmId || !newMemberUserId) return;
    addMatterMember.mutate(
      {
        firmId,
        matterId,
        userId: newMemberUserId,
        accessLevel: newMemberAccess,
        grantedBy: userId,
      },
      {
        onSuccess: () => {
          setNewMemberUserId('');
          setNewMemberAccess('viewer');
        },
      },
    );
  }

  const detailTabs: Array<{ key: MatterTab; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'tasks', label: 'Tasks', count: tasks.length },
    { key: 'calendar', label: 'Calendar', count: events.length },
    { key: 'documents', label: 'Documents' },
    ...(canViewBilling
      ? [{ key: 'billing' as const, label: 'Billing', count: matterInvoices.length }]
      : []),
  ];

  return (
    <div className="animate-rise space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/5 px-5 py-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="mb-2 inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] text-ink-500 transition hover:text-ink-300"
            >
              <Icon name="arrow" className="h-3 w-3 rotate-180" />
              All matters
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl text-ink-50">{matter.title}</h2>
              <MatterStatusBadge status={matter.status} />
            </div>
            <p className="mt-1 font-mono text-[11px] text-ink-500">{matter.matter_number}</p>
          </div>
          {can('matters.update_all') || can('matters.update_assigned') ? (
            <Button variant="secondary" onClick={() => setEditOpen(true)}>
              <Icon name="edit" className="h-3.5 w-3.5" />
              Edit matter
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-3">
          <Tabs tabs={detailTabs} value={tab} onChange={setTab} />
        </div>
      </Card>

      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <SectionHeader title="Matter summary" />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Fact
                label="Client"
                value={
                  linkedClient
                    ? `${linkedClient.name}${linkedClient.email ? ` (${linkedClient.email})` : ''}`
                    : (matter.clients?.name ?? '—')
                }
              />
              <Fact label="Practice area" value={matter.practice_area ?? '—'} />
              <Fact label="Opened" value={formatDate(matter.opened_on)} />
              <Fact label="Closed" value={formatDate(matter.closed_on)} />
              <Fact
                label="Responsible"
                value={
                  matter.responsible_user_id
                    ? (memberById.get(matter.responsible_user_id)?.profiles?.full_name ??
                      'Member')
                    : 'Unassigned'
                }
              />
              <Fact label="Last updated" value={relativeTime(matter.updated_at)} />
            </div>
          </Card>

          <Card>
            <SectionHeader
              title="Working team"
              description="Access levels are stored in matter_members and enforced by can_access_matter()."
            />
            {canManageTeam && unassignedFirmMembers.length > 0 && (
              <form
                onSubmit={submitAddMember}
                className="flex flex-wrap items-center gap-2 border-b border-white/5 px-5 py-3"
              >
                <Select
                  aria-label="Add firm member to matter"
                  value={newMemberUserId}
                  onChange={(event) => setNewMemberUserId(event.target.value)}
                  className="min-w-0 flex-1 py-1.5 text-[11px]"
                >
                  <option value="">Add member…</option>
                  {unassignedFirmMembers.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {member.profiles?.full_name ?? 'Unnamed member'}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Matter access level"
                  value={newMemberAccess}
                  onChange={(event) =>
                    setNewMemberAccess(event.target.value as MatterAccessLevel)
                  }
                  className="w-24 py-1.5 text-[11px]"
                >
                  {MATTER_ACCESS_LEVELS.filter(
                    (level) => canGrantLead || level !== 'lead',
                  ).map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </Select>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={!newMemberUserId || addMatterMember.isPending}
                >
                  Add
                </Button>
              </form>
            )}
            {(addMatterMember.error || updateMatterMember.error || removeMatterMember.error) && (
              <div className="border-b border-white/5 px-5 py-3">
                <ErrorNotice
                  message={messageForError(
                    addMatterMember.error ??
                      updateMatterMember.error ??
                      removeMatterMember.error,
                  )}
                />
              </div>
            )}
            {membersQuery.isPending ? (
              <LoadingBlock label="Loading team…" />
            ) : membersQuery.error ? (
              <div className="p-4">
                <ErrorNotice message={messageForError(membersQuery.error)} />
              </div>
            ) : matterMembers.length === 0 ? (
              <p className="px-5 py-6 text-xs text-ink-500">
                No explicit matter members. Members with firm-wide matter access can still open this
                file.
              </p>
            ) : (
              <ul className="divide-y divide-white/5">
                {matterMembers.map((member) => {
                  const firmMember = memberById.get(member.user_id);
                  const displayName =
                    member.profiles?.full_name ??
                    firmMember?.profiles?.full_name ??
                    'Unnamed member';
                  const roleName =
                    member.roles?.name ?? firmMember?.roles?.name ?? 'Member';
                  const isSelf = member.user_id === userId;
                  return (
                    <li
                      key={member.user_id}
                      className="flex items-center justify-between gap-2 px-5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs text-ink-200">{displayName}</p>
                        <p className="text-[10px] text-ink-500">{roleName}</p>
                      </div>
                      {canManageTeam ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Select
                            aria-label={`Access level for ${displayName}`}
                            value={member.access_level}
                            disabled={member.access_level === 'lead' && !canGrantLead}
                            onChange={(event) =>
                              updateMatterMember.mutate({
                                matterId,
                                userId: member.user_id,
                                accessLevel: event.target.value as MatterAccessLevel,
                              })
                            }
                            className="w-24 py-1 text-[10px]"
                          >
                            {MATTER_ACCESS_LEVELS.filter(
                              (level) =>
                                canGrantLead ||
                                level !== 'lead' ||
                                member.access_level === 'lead',
                            ).map((level) => (
                              <option key={level} value={level}>
                                {level}
                              </option>
                            ))}
                          </Select>
                          {!isSelf && (
                            <IconButton
                              name="trash"
                              label={`Remove ${displayName}`}
                              onClick={() =>
                                removeMatterMember.mutate({
                                  matterId,
                                  userId: member.user_id,
                                })
                              }
                              className="hover:text-red-300"
                            />
                          )}
                        </div>
                      ) : (
                        <Badge tone={member.access_level === 'lead' ? 'brass' : 'neutral'}>
                          {member.access_level}
                        </Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'tasks' && (
        <Card>
          <SectionHeader
            title="Matter tasks"
            description="Tasks inherit matter access; assignees can update their own work."
            actions={
              can('tasks.create') ? (
                <Button onClick={() => setTaskOpen(true)}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  New task
                </Button>
              ) : undefined
            }
          />
          {tasksQuery.isPending ? (
            <LoadingBlock />
          ) : tasks.length === 0 ? (
            <EmptyState
              icon="tasks"
              title="No tasks on this matter"
              message="Add the next step so the team knows what to pick up."
            />
          ) : (
            <ul className="divide-y divide-white/5">
              {tasks.map((task) => (
                <MatterTaskRow
                  key={task.id}
                  task={task}
                  onToggle={() =>
                    toggleTask.mutate({
                      taskId: task.id,
                      status: task.status === 'done' ? 'todo' : 'done',
                    })
                  }
                />
              ))}
            </ul>
          )}
          {toggleTask.error && (
            <div className="border-t border-white/5 p-4">
              <ErrorNotice message={messageForError(toggleTask.error)} />
            </div>
          )}
        </Card>
      )}

      {tab === 'calendar' && (
        <Card>
          <SectionHeader
            title="Matter calendar"
            description="Hearings, deadlines and filings linked to this matter."
            actions={
              can('calendar.manage') ? (
                <Button onClick={() => setEventOpen(true)}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  New event
                </Button>
              ) : undefined
            }
          />
          {eventsQuery.isPending ? (
            <LoadingBlock />
          ) : events.length === 0 ? (
            <EmptyState
              icon="calendar"
              title="No events scheduled"
              message="Add a hearing or deadline to keep this matter on the court calendar."
            />
          ) : (
            <ul className="divide-y divide-white/5">
              {events.map((event) => (
                <MatterEventRow key={event.id} event={event} />
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === 'documents' && (
        <DocumentPanel
          matterId={matterId}
          title="Matter documents"
          description="Matter-scoped uploads. Visibility can be narrowed to private or widened to the firm if your role allows it."
        />
      )}

      {tab === 'billing' && canViewBilling && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <SectionHeader
              title="Matter invoices"
              description="Invoices and payments linked to this matter."
              actions={
                <Badge tone="neutral">{matterInvoices.length}</Badge>
              }
            />
            {matterInvoices.length === 0 ? (
              <EmptyState
                icon="billing"
                title="No invoices on this matter"
                message="Create an invoice from the Billing module to bill time and disbursements for this matter."
              />
            ) : (
              <ul className="divide-y divide-white/5">
                {matterInvoices.map((invoice) => {
                  const { paidCents, remainingCents } = invoiceTotals(invoice, invoice.payments);
                  return (
                    <li
                      key={invoice.id}
                      className="flex items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-mono text-xs text-ink-100">{invoice.number}</p>
                          <InvoiceStatusBadge status={invoice.status} />
                        </div>
                        <p className="mt-0.5 text-[10px] text-ink-500">
                          Issued {formatDate(invoice.issued_on)} · Due {formatDate(invoice.due_on)}
                          {' · '}
                          Paid {formatCurrency(paidCents, invoice.currency)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs font-medium tabular-nums text-ink-100">
                          {formatCurrency(invoice.total_cents, invoice.currency)}
                        </p>
                        <p className="text-[10px] tabular-nums text-ink-500">
                          {remainingCents > 0 && invoice.status !== 'void'
                            ? `${formatCurrency(remainingCents, invoice.currency)} due`
                            : 'Settled'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Time entries"
              description="Billable and non-billable time captured against this matter."
              actions={<Badge tone="neutral">{matterTime.length}</Badge>}
            />
            {timeQuery.isPending ? (
              <LoadingBlock label="Loading time…" />
            ) : matterTime.length === 0 ? (
              <p className="px-5 py-6 text-xs text-ink-500">
                No time entries logged on this matter yet.
              </p>
            ) : (
              <ul className="divide-y divide-white/5">
                {matterTime.slice(0, 8).map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs text-ink-200">{entry.narrative}</p>
                      <p className="text-[10px] text-ink-500">
                        {formatDate(entry.entry_date)} · {TIME_ENTRY_STATUS_LABELS[entry.status]}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xs tabular-nums text-ink-200">
                        {(entry.minutes / 60).toFixed(2)}h
                      </p>
                      <p className="text-[10px] tabular-nums text-ink-500">
                        {entry.billable
                          ? formatCurrency(Math.round((entry.minutes / 60) * entry.rate_cents))
                          : 'No charge'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <MatterEditModal
        open={editOpen}
        matter={matter}
        onClose={() => setEditOpen(false)}
      />

      {taskOpen && (
        <TaskFormModal
          open
          task={null}
          defaultMatterId={matterId}
          matterOptions={[
            {
              id: matter.id,
              label: `${matter.matter_number} — ${matter.title}`,
            },
          ]}
          onClose={() => setTaskOpen(false)}
        />
      )}

      {eventOpen && (
        <CourtEventFormModal
          open
          event={null}
          defaultMatterId={matterId}
          matterOptions={[
            {
              id: matter.id,
              label: `${matter.matter_number} — ${matter.title}`,
            },
          ]}
          onClose={() => setEventOpen(false)}
        />
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">{label}</p>
      <p className="mt-1 text-sm text-ink-200">{value}</p>
    </div>
  );
}

function MatterTaskRow({
  task,
  onToggle,
}: {
  task: TaskWithRelations;
  onToggle: () => void;
}) {
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <button
        type="button"
        onClick={onToggle}
        aria-label={task.status === 'done' ? 'Reopen task' : 'Mark task done'}
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition ${
          task.status === 'done'
            ? 'border-sage-400/50 bg-sage-400/20 text-sage-400'
            : 'border-ink-600 text-transparent hover:border-brass-400 hover:text-brass-400'
        }`}
      >
        <Icon name="check" className="h-3 w-3" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className={`text-sm ${
              task.status === 'done' ? 'text-ink-500 line-through' : 'text-ink-100'
            }`}
          >
            {task.title}
          </p>
          <TaskStatusBadge status={task.status} />
          <TaskPriorityBadge priority={task.priority} />
        </div>
        <p className="mt-0.5 text-[10px] text-ink-500">
          {task.due_at ? `Due ${formatDate(task.due_at)}` : 'No due date'}
        </p>
      </div>
    </li>
  );
}

function MatterEventRow({ event }: { event: CourtEventWithRelations }) {
  return (
    <li className="flex items-start justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-ink-100">{event.title}</p>
          <EventTypeBadge type={event.event_type} />
        </div>
        <p className="mt-0.5 text-[10px] text-ink-500">
          {formatDate(event.starts_at)}
          {event.location ? ` · ${event.location}` : ''}
          {event.judge ? ` · ${event.judge}` : ''}
        </p>
      </div>
    </li>
  );
}

function MatterEditModal({
  open,
  matter,
  onClose,
}: {
  open: boolean;
  matter: MatterWithRelations;
  onClose: () => void;
}) {
  const { members } = useWorkspace();
  const updateMatter = useUpdateMatter();

  const [title, setTitle] = useState(matter.title);
  const [practiceArea, setPracticeArea] = useState(matter.practice_area ?? '');
  const [status, setStatus] = useState<MatterStatus>(matter.status);
  const [responsibleUserId, setResponsibleUserId] = useState(matter.responsible_user_id ?? '');
  const [closedOn, setClosedOn] = useState(toDateInput(matter.closed_on));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(matter.title);
    setPracticeArea(matter.practice_area ?? '');
    setStatus(matter.status);
    setResponsibleUserId(matter.responsible_user_id ?? '');
    setClosedOn(toDateInput(matter.closed_on));
    setError(null);
  }, [open, matter]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    try {
      await updateMatter.mutateAsync({
        matterId: matter.id,
        patch: {
          title: title.trim(),
          practice_area: practiceArea.trim() || null,
          status,
          responsible_user_id: responsibleUserId || null,
          closed_on: status === 'closed' || status === 'archived' ? closedOn || null : null,
        },
      });
      onClose();
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit matter"
      description="Status and assignment changes are validated against matters.update_all or matter-level access."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={updateMatter.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="matter-edit-form" disabled={updateMatter.isPending}>
            {updateMatter.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="matter-edit-form" onSubmit={(event) => void submit(event)} className="space-y-3.5">
        {error && <ErrorNotice message={error} />}
        <Field label="Title" htmlFor="matter-edit-title" required>
          <TextInput
            id="matter-edit-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={300}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Practice area" htmlFor="matter-edit-area">
            <TextInput
              id="matter-edit-area"
              value={practiceArea}
              onChange={(event) => setPracticeArea(event.target.value)}
            />
          </Field>
          <Field label="Responsible attorney" htmlFor="matter-edit-responsible">
            <Select
              id="matter-edit-responsible"
              value={responsibleUserId}
              onChange={(event) => setResponsibleUserId(event.target.value)}
            >
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.profiles?.full_name ?? 'Unnamed member'}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status" htmlFor="matter-edit-status">
            <Select
              id="matter-edit-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as MatterStatus)}
            >
              {MATTER_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {MATTER_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Closed on" htmlFor="matter-edit-closed">
            <TextInput
              id="matter-edit-closed"
              type="date"
              value={closedOn}
              onChange={(event) => setClosedOn(event.target.value)}
              disabled={status !== 'closed' && status !== 'archived'}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
