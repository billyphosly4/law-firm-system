import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  TIME_ENTRY_STATUSES,
  TIME_ENTRY_STATUS_LABELS,
  type TimeEntryStatus,
} from '@lexflow/shared';
import {
  useCreateTimeEntry,
  useDeleteTimeEntry,
  useMatters,
  useTimeEntries,
  useUpdateTimeEntry,
} from '../../hooks/usePractice';
import type { TimeEntryWithRelations } from '../../lib/database';
import {
  formatCurrency,
  formatDate,
  messageForError,
  toDateInput,
} from '../../lib/format';
import { useWorkspace } from '../../lib/workspace';
import { Icon } from '../Icon';
import {
  Avatar,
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
  StatCard,
  Textarea,
  TextInput,
} from '../ui';

type StatusFilter = TimeEntryStatus | 'all';

function hours(minutes: number): string {
  return (minutes / 60).toFixed(2);
}

function amountFor(entry: Pick<TimeEntryWithRelations, 'minutes' | 'rate_cents' | 'billable'>) {
  if (!entry.billable) return 0;
  return Math.round((entry.minutes / 60) * entry.rate_cents);
}

export function TimeModule() {
  const { can, members, userId } = useWorkspace();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [matterId, setMatterId] = useState('');
  const [entryUserId, setEntryUserId] = useState('');
  const [billableFilter, setBillableFilter] = useState<'all' | 'billable' | 'nonbillable'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TimeEntryWithRelations | null>(null);

  const mattersQuery = useMatters({});
  const timeQuery = useTimeEntries({
    status,
    matterId: matterId || null,
    userId: entryUserId || null,
    billable: billableFilter === 'all' ? null : billableFilter === 'billable',
    from: fromDate || undefined,
    to: toDate || undefined,
    search,
  });
  const updateEntry = useUpdateTimeEntry();
  const deleteEntry = useDeleteTimeEntry();

  const matters = mattersQuery.data ?? [];
  const entries = timeQuery.data ?? [];
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  );

  const billableEntries = entries.filter((entry) => entry.billable && entry.status !== 'written_off');
  const unbilled = entries.filter(
    (entry) => entry.billable && (entry.status === 'draft' || entry.status === 'submitted'),
  );
  const readyToBillCount = unbilled.filter((entry) => entry.status === 'submitted').length;
  const totalMinutes = entries.reduce((total, entry) => total + entry.minutes, 0);
  const unbilledCents = unbilled.reduce((total, entry) => total + amountFor(entry), 0);

  function canEdit(entry: TimeEntryWithRelations): boolean {
    return (
      can('time.manage') ||
      (entry.user_id === userId && entry.status === 'draft')
    );
  }

  function submitForBilling(entry: TimeEntryWithRelations): void {
    updateEntry.mutate({
      entryId: entry.id,
      patch: { status: 'submitted' },
    });
  }

  function remove(entry: TimeEntryWithRelations): void {
    if (
      !window.confirm(
        `Delete the ${hours(entry.minutes)}h entry from ${formatDate(entry.entry_date)}?`,
      )
    ) {
      return;
    }
    deleteEntry.mutate(entry.id);
  }

  return (
    <div className="animate-rise space-y-5">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Hours captured"
          value={hours(totalMinutes)}
          detail={`${entries.length} entries in this view`}
          tone="brass"
        />
        <StatCard
          label="Billable hours"
          value={hours(billableEntries.reduce((total, entry) => total + entry.minutes, 0))}
          detail={`${billableEntries.length} billable entries`}
          tone="sage"
        />
        <StatCard
          label="Unbilled value"
          value={formatCurrency(unbilledCents)}
          detail={`${readyToBillCount} submitted ready to bill · ${unbilled.length - readyToBillCount} draft`}
          tone="brass"
        />
        <StatCard
          label="Billed"
          value={formatCurrency(
            entries
              .filter((entry) => entry.status === 'billed')
              .reduce((total, entry) => total + amountFor(entry), 0),
          )}
          detail="Linked to invoice drafts or sent invoices"
          tone="neutral"
        />
      </section>

      <Card>
        <SectionHeader
          eyebrow="Time capture"
          title="Bill the work you actually did"
          description="Narratives, hours and rates stay attached to the matter and the member who performed the work."
          actions={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={!can('time.create')}
              title={can('time.create') ? undefined : 'Your role cannot log time'}
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              Log time
            </Button>
          }
        />

        <div className="grid gap-2 border-b border-white/5 px-5 py-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="relative">
            <span className="sr-only">Search time entries</span>
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
            />
            <TextInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search narrative"
              className="pl-8"
            />
          </label>
          <Select value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="all">All statuses</option>
            {TIME_ENTRY_STATUSES.map((value) => (
              <option key={value} value={value}>
                {TIME_ENTRY_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
          <Select value={matterId} onChange={(event) => setMatterId(event.target.value)}>
            <option value="">All matters</option>
            {matters.map((matter) => (
              <option key={matter.id} value={matter.id}>
                {matter.matter_number} — {matter.title}
              </option>
            ))}
          </Select>
          <Select value={entryUserId} onChange={(event) => setEntryUserId(event.target.value)}>
            <option value="">Everyone</option>
            {members.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.profiles?.full_name ?? 'Unnamed member'}
              </option>
            ))}
          </Select>
          <Select
            value={billableFilter}
            onChange={(event) =>
              setBillableFilter(event.target.value as 'all' | 'billable' | 'nonbillable')
            }
          >
            <option value="all">Billable + non-billable</option>
            <option value="billable">Billable only</option>
            <option value="nonbillable">Non-billable only</option>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-5 py-2.5 text-[11px] text-ink-400">
          <span>Date range:</span>
          <TextInput
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="w-36 py-1 text-[11px]"
          />
          <span>to</span>
          <TextInput
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="w-36 py-1 text-[11px]"
          />
          {(fromDate || toDate) && (
            <Button
              variant="ghost"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
            >
              Clear dates
            </Button>
          )}
        </div>

        {timeQuery.isPending ? (
          <LoadingBlock label="Loading time entries…" />
        ) : timeQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(timeQuery.error)}
              onRetry={() => void timeQuery.refetch()}
            />
          </div>
        ) : entries.length === 0 ? (
          <EmptyState
            icon="time"
            title="No time entries in this view"
            message="Log time against a matter, or widen the filters to see earlier work."
          />
        ) : (
          <ul className="divide-y divide-white/5">
            {entries.map((entry) => {
              const editable = canEdit(entry);
              const owner = memberById.get(entry.user_id);
              return (
                <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
                  <Avatar name={owner?.profiles?.full_name ?? 'Member'} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-ink-100">{entry.narrative}</p>
                      <Badge
                        tone={
                          entry.status === 'billed'
                            ? 'success'
                            : entry.status === 'written_off'
                              ? 'neutral'
                              : entry.status === 'submitted'
                                ? 'info'
                                : 'neutral'
                        }
                      >
                        {TIME_ENTRY_STATUS_LABELS[entry.status]}
                      </Badge>
                      {entry.billable && entry.status === 'submitted' && !entry.invoice_id && (
                        <Badge tone="brass">Ready to bill</Badge>
                      )}
                      {!entry.billable && <Badge tone="neutral">Non-billable</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-ink-500">
                      {entry.matters
                        ? `${entry.matters.matter_number} · ${entry.matters.title}`
                        : 'Matter unavailable'}
                      {' · '}
                      {owner?.profiles?.full_name ?? 'Member'} · {formatDate(entry.entry_date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs tabular-nums text-ink-200">{hours(entry.minutes)}h</p>
                    <p className="text-[10px] tabular-nums text-ink-500">
                      {entry.billable
                        ? `${formatCurrency(entry.rate_cents)}/h · ${formatCurrency(amountFor(entry))}`
                        : 'No charge'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {editable && entry.status === 'draft' && (
                      <Button
                        variant="secondary"
                        onClick={() => submitForBilling(entry)}
                        disabled={updateEntry.isPending}
                      >
                        Submit
                      </Button>
                    )}
                    {editable && (
                      <IconButton
                        name="edit"
                        label="Edit time entry"
                        onClick={() => {
                          setEditing(entry);
                          setFormOpen(true);
                        }}
                      />
                    )}
                    {editable && (
                      <IconButton
                        name="trash"
                        label="Delete time entry"
                        onClick={() => remove(entry)}
                        className="hover:text-red-300"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {(updateEntry.error || deleteEntry.error) && (
          <div className="border-t border-white/5 p-4">
            <ErrorNotice message={messageForError(updateEntry.error ?? deleteEntry.error)} />
          </div>
        )}
      </Card>

      <TimeEntryFormModal
        open={formOpen}
        entry={editing}
        matterOptions={matters.map((matter) => ({
          id: matter.id,
          label: `${matter.matter_number} — ${matter.title}`,
        }))}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function TimeEntryFormModal({
  open,
  entry,
  matterOptions,
  onClose,
}: {
  open: boolean;
  entry: TimeEntryWithRelations | null;
  matterOptions: Array<{ id: string; label: string }>;
  onClose: () => void;
}) {
  const { firmId, userId, can } = useWorkspace();
  const createEntry = useCreateTimeEntry();
  const updateEntry = useUpdateTimeEntry();

  const [matterId, setMatterId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [hoursInput, setHoursInput] = useState('1');
  const [rate, setRate] = useState('0.00');
  const [billable, setBillable] = useState(true);
  const [status, setStatus] = useState<TimeEntryStatus>('draft');
  const [narrative, setNarrative] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMatterId(entry?.matter_id ?? matterOptions[0]?.id ?? '');
    setEntryDate(entry?.entry_date ?? new Date().toISOString().slice(0, 10));
    setHoursInput(entry ? (entry.minutes / 60).toFixed(2) : '1');
    setRate(entry ? (entry.rate_cents / 100).toFixed(2) : '0.00');
    setBillable(entry?.billable ?? true);
    setStatus(entry?.status ?? 'draft');
    setNarrative(entry?.narrative ?? '');
    setError(null);
  }, [open, entry, matterOptions]);

  const pending = createEntry.isPending || updateEntry.isPending;
  const hoursValue = Number.parseFloat(hoursInput) || 0;
  const minutes = Math.round(hoursValue * 60);
  const rateCents = Math.max(0, Math.round((Number.parseFloat(rate) || 0) * 100));
  const amount = billable ? Math.round((minutes / 60) * rateCents) : 0;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!matterId) {
      setError('Choose the matter this time belongs to.');
      return;
    }
    if (!narrative.trim()) {
      setError('A narrative is required.');
      return;
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      setError('Enter time greater than zero.');
      return;
    }
    if (minutes > 1440) {
      setError('A single entry cannot exceed 24 hours.');
      return;
    }

    try {
      if (entry) {
        await updateEntry.mutateAsync({
          entryId: entry.id,
          patch: {
            entry_date: entryDate,
            minutes,
            billable,
            rate_cents: rateCents,
            narrative: narrative.trim(),
            status,
          },
        });
      } else {
        if (!firmId || !userId) {
          setError('No active firm or user.');
          return;
        }
        await createEntry.mutateAsync({
          firmId,
          matterId,
          userId,
          entryDate,
          minutes,
          billable,
          rateCents,
          narrative: narrative.trim(),
          status,
        });
      }
      onClose();
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={entry ? 'Edit time entry' : 'Log time'}
      description="Time is written to time_entries with the caller as owner and matter access re-checked by RLS."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="time-entry-form" disabled={pending}>
            {pending ? 'Saving…' : entry ? 'Save changes' : 'Save entry'}
          </Button>
        </>
      }
    >
      <form id="time-entry-form" onSubmit={(event) => void submit(event)} className="space-y-3.5">
        {error && <ErrorNotice message={error} />}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Matter" htmlFor="time-matter" required>
            <Select
              id="time-matter"
              value={matterId}
              onChange={(event) => setMatterId(event.target.value)}
              disabled={Boolean(entry)}
              required
            >
              <option value="">Select a matter</option>
              {matterOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date" htmlFor="time-date" required>
            <TextInput
              id="time-date"
              type="date"
              value={toDateInput(entryDate)}
              onChange={(event) => setEntryDate(event.target.value)}
              required
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Hours" htmlFor="time-hours" required>
            <TextInput
              id="time-hours"
              type="number"
              min="0.01"
              max="24"
              step="0.01"
              value={hoursInput}
              onChange={(event) => setHoursInput(event.target.value)}
              required
            />
          </Field>
          <Field label="Hourly rate" htmlFor="time-rate">
            <TextInput
              id="time-rate"
              type="number"
              min="0"
              step="0.01"
              value={rate}
              onChange={(event) => setRate(event.target.value)}
            />
          </Field>
          <Field label="Amount">
            <div className="rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-right text-xs tabular-nums text-ink-300">
              {formatCurrency(amount)}
            </div>
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status" htmlFor="time-status">
            <Select
              id="time-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TimeEntryStatus)}
              disabled={Boolean(entry) && !can('time.manage')}
            >
              {TIME_ENTRY_STATUSES.filter(
                (value) => can('time.manage') || value === 'draft' || value === 'submitted',
              ).map((value) => (
                <option key={value} value={value}>
                  {TIME_ENTRY_STATUS_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Billing">
            <label className="flex h-[34px] items-center gap-2 rounded-lg border border-ink-700 bg-ink-950 px-3 text-xs text-ink-200">
              <input
                type="checkbox"
                checked={billable}
                onChange={(event) => setBillable(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--color-brass-400)]"
              />
              Billable time
            </label>
          </Field>
        </div>

        <Field label="Narrative" htmlFor="time-narrative" required>
          <Textarea
            id="time-narrative"
            value={narrative}
            onChange={(event) => setNarrative(event.target.value)}
            placeholder="Reviewed financing documents and drafted board consents."
            maxLength={2000}
            required
          />
        </Field>
      </form>
    </Modal>
  );
}
