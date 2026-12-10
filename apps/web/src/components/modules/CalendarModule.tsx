import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { CourtEventWithRelations } from '../../lib/database';
import {
  useCourtEvents,
  useCreateCourtEvent,
  useDeleteCourtEvent,
  useMatters,
  useUpdateCourtEvent,
} from '../../hooks/usePractice';
import {
  cn,
  formatDate,
  formatDateTime,
  messageForError,
  monthMatrix,
  sameDay,
  toDateTimeLocal,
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
  Textarea,
  TextInput,
} from '../ui';
import { EventTypeBadge } from './shared';

const EVENT_TYPES = ['hearing', 'deadline', 'deposition', 'meeting', 'filing', 'other'] as const;
type EventType = (typeof EVENT_TYPES)[number];

type CalendarView = 'calendar' | 'list';

export function CalendarModule() {
  const { can } = useWorkspace();
  const [view, setView] = useState<CalendarView>('calendar');
  const [cursor, setCursor] = useState(() => new Date());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CourtEventWithRelations | null>(null);

  const mattersQuery = useMatters({});
  const eventsQuery = useCourtEvents({});
  const deleteEvent = useDeleteCourtEvent();

  const matters = mattersQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const matterOptions = matters.map((matter) => ({
    id: matter.id,
    label: `${matter.matter_number} — ${matter.title}`,
  }));

  const cells = useMemo(
    () => monthMatrix(cursor.getFullYear(), cursor.getMonth()),
    [cursor],
  );

  const upcoming = events
    .filter((event) => new Date(event.starts_at).getTime() >= Date.now() - 86_400_000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  function eventsOn(date: Date): CourtEventWithRelations[] {
    return events.filter((event) => sameDay(new Date(event.starts_at), date));
  }

  function shiftMonth(delta: number): void {
    setCursor((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  }

  function remove(event: CourtEventWithRelations): void {
    if (!window.confirm(`Delete “${event.title}”?`)) return;
    deleteEvent.mutate(event.id);
  }

  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(cursor);

  return (
    <div className="animate-rise space-y-5">
      <Card>
        <SectionHeader
          eyebrow="Court calendar"
          title="Hearings, deadlines & filings"
          description="Every event is scoped to a matter you can access. Calendar management is role-gated."
          actions={
            <>
              <Tabs
                tabs={[
                  { key: 'calendar', label: 'Calendar' },
                  { key: 'list', label: 'List' },
                ]}
                value={view}
                onChange={setView}
              />
              {can('calendar.manage') && (
                <Button
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  New event
                </Button>
              )}
            </>
          }
        />

        {eventsQuery.isPending ? (
          <LoadingBlock label="Loading calendar…" />
        ) : eventsQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(eventsQuery.error)}
              onRetry={() => void eventsQuery.refetch()}
            />
          </div>
        ) : view === 'calendar' ? (
          <div>
            <div className="flex items-center justify-between border-b border-white/5 px-5 py-3">
              <div className="flex items-center gap-1">
                <Button variant="ghost" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                  <Icon name="chevron" className="h-4 w-4 rotate-90" />
                </Button>
                <p className="min-w-[150px] text-center font-display text-lg text-ink-50">
                  {monthLabel}
                </p>
                <Button variant="ghost" onClick={() => shiftMonth(1)} aria-label="Next month">
                  <Icon name="chevron" className="h-4 w-4 -rotate-90" />
                </Button>
                <Button variant="ghost" onClick={() => setCursor(new Date())}>
                  Today
                </Button>
              </div>
              <Badge tone="neutral">{events.length} events</Badge>
            </div>

            <div className="grid grid-cols-7 border-b border-white/5 text-center">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                <div
                  key={day}
                  className="px-1 py-2 text-[10px] uppercase tracking-[0.14em] text-ink-500"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {cells.map((cell) => {
                const dayEvents = eventsOn(cell.date);
                const isToday = sameDay(cell.date, new Date());
                return (
                  <div
                    key={cell.date.toISOString()}
                    className={cn(
                      'min-h-[92px] border-r border-b border-white/5 p-1.5 last:border-r-0',
                      cell.inMonth ? 'bg-transparent' : 'bg-ink-950/40',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          'grid h-5 w-5 place-items-center rounded-full text-[10px]',
                          isToday
                            ? 'bg-brass-400 font-semibold text-ink-950'
                            : cell.inMonth
                              ? 'text-ink-300'
                              : 'text-ink-600',
                        )}
                      >
                        {cell.date.getDate()}
                      </span>
                      {dayEvents.length > 2 && (
                        <span className="text-[9px] text-ink-500">+{dayEvents.length - 2}</span>
                      )}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {dayEvents.slice(0, 2).map((event) => (
                        <button
                          key={event.id}
                          type="button"
                          onClick={() => {
                            setEditing(event);
                            setFormOpen(true);
                          }}
                          className="block w-full truncate rounded bg-brass-400/15 px-1 py-0.5 text-left text-[9px] text-brass-200 hover:bg-brass-400/25"
                          title={event.title}
                        >
                          {event.title}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : upcoming.length === 0 ? (
          <EmptyState
            icon="calendar"
            title="No upcoming events"
            message="Add a hearing, filing deadline or deposition to the calendar."
          />
        ) : (
          <ul className="divide-y divide-white/5">
            {upcoming.map((event) => (
              <li key={event.id} className="flex items-start gap-3 px-5 py-3">
                <div className="w-12 shrink-0 rounded-lg border border-ink-700 bg-ink-950 px-1 py-1.5 text-center">
                  <p className="text-[9px] uppercase text-brass-400">
                    {new Intl.DateTimeFormat('en-US', { month: 'short' }).format(
                      new Date(event.starts_at),
                    )}
                  </p>
                  <p className="font-display text-lg leading-none text-ink-100">
                    {new Date(event.starts_at).getDate()}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-ink-100">{event.title}</p>
                    <EventTypeBadge type={event.event_type} />
                  </div>
                  <p className="mt-0.5 text-[11px] text-ink-400">
                    {formatDateTime(event.starts_at)}
                    {event.ends_at ? ` – ${formatDateTime(event.ends_at)}` : ''}
                  </p>
                  <p className="truncate text-[10px] text-ink-500">
                    {event.matters
                      ? `${event.matters.matter_number} · ${event.matters.title}`
                      : 'Matter removed'}
                    {event.location ? ` · ${event.location}` : ''}
                    {event.judge ? ` · ${event.judge}` : ''}
                  </p>
                </div>
                {can('calendar.manage') && (
                  <div className="flex shrink-0 items-center gap-1">
                    <IconButton
                      name="edit"
                      label={`Edit ${event.title}`}
                      onClick={() => {
                        setEditing(event);
                        setFormOpen(true);
                      }}
                    />
                    <IconButton
                      name="trash"
                      label={`Delete ${event.title}`}
                      onClick={() => remove(event)}
                      className="hover:text-red-300"
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {deleteEvent.error && (
          <div className="border-t border-white/5 p-4">
            <ErrorNotice message={messageForError(deleteEvent.error)} />
          </div>
        )}
      </Card>

      <CourtEventFormModal
        open={formOpen}
        event={editing}
        matterOptions={matterOptions}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

export function CourtEventFormModal({
  open,
  event,
  matterOptions,
  defaultMatterId,
  onClose,
}: {
  open: boolean;
  event: CourtEventWithRelations | null;
  matterOptions: Array<{ id: string; label: string }>;
  defaultMatterId?: string | null;
  onClose: () => void;
}) {
  const { can, firmId } = useWorkspace();
  const canManageCalendar = can('calendar.manage');
  const createEvent = useCreateCourtEvent();
  const updateEvent = useUpdateCourtEvent();

  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState<EventType>('hearing');
  const [matterId, setMatterId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [location, setLocation] = useState('');
  const [judge, setJudge] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(event?.title ?? '');
    setEventType((event?.event_type as EventType) ?? 'hearing');
    setMatterId(event?.matter_id ?? defaultMatterId ?? '');
    setStartsAt(toDateTimeLocal(event?.starts_at ?? null));
    setEndsAt(toDateTimeLocal(event?.ends_at ?? null));
    setLocation(event?.location ?? '');
    setJudge(event?.judge ?? '');
    setNotes(event?.notes ?? '');
    setError(null);
  }, [open, event, defaultMatterId]);

  const pending = createEvent.isPending || updateEvent.isPending;

  async function submit(formEvent: FormEvent<HTMLFormElement>): Promise<void> {
    formEvent.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('An event title is required.');
      return;
    }
    if (!matterId) {
      setError('Court events must belong to a matter.');
      return;
    }
    if (!startsAt) {
      setError('A start date and time is required.');
      return;
    }
    if (endsAt && new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
      setError('The end time cannot be before the start time.');
      return;
    }

    const titleValue = title.trim();
    const startsAtValue = new Date(startsAt).toISOString();
    const endsAtValue = endsAt ? new Date(endsAt).toISOString() : null;
    const locationValue = location.trim() || null;
    const judgeValue = judge.trim() || null;
    const notesValue = notes.trim() || null;

    try {
      if (event) {
        await updateEvent.mutateAsync({
          eventId: event.id,
          patch: {
            title: titleValue,
            event_type: eventType,
            starts_at: startsAtValue,
            ends_at: endsAtValue,
            location: locationValue,
            judge: judgeValue,
            notes: notesValue,
          },
        });
      } else {
        if (!firmId) {
          setError('No active firm.');
          return;
        }
        await createEvent.mutateAsync({
          firmId,
          matterId,
          title: titleValue,
          eventType,
          startsAt: startsAtValue,
          endsAt: endsAtValue,
          location: locationValue,
          judge: judgeValue,
          notes: notesValue,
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
      title={
        event ? (canManageCalendar ? 'Edit court event' : 'Court event details') : 'New court event'
      }
      description="Calendar writes require calendar.manage and access to the selected matter."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {canManageCalendar ? 'Cancel' : 'Close'}
          </Button>
          {canManageCalendar && (
            <Button type="submit" form="event-form" disabled={pending}>
              {pending ? 'Saving…' : event ? 'Save changes' : 'Create event'}
            </Button>
          )}
        </>
      }
    >
      <form id="event-form" onSubmit={(formEvent) => void submit(formEvent)} className="space-y-3.5">
        {error && <ErrorNotice message={error} />}
        <Field label="Title" htmlFor="event-title" required>
          <TextInput
            id="event-title"
            value={title}
            onChange={(changeEvent) => setTitle(changeEvent.target.value)}
            required
            maxLength={300}
            placeholder="Motion hearing"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type" htmlFor="event-type">
            <Select
              id="event-type"
              value={eventType}
              onChange={(changeEvent) => setEventType(changeEvent.target.value as EventType)}
            >
              {EVENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Matter" htmlFor="event-matter" required>
            <Select
              id="event-matter"
              value={matterId}
              onChange={(changeEvent) => setMatterId(changeEvent.target.value)}
              disabled={Boolean(event)}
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
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts" htmlFor="event-starts" required>
            <TextInput
              id="event-starts"
              type="datetime-local"
              value={startsAt}
              onChange={(changeEvent) => setStartsAt(changeEvent.target.value)}
              required
            />
          </Field>
          <Field label="Ends" htmlFor="event-ends">
            <TextInput
              id="event-ends"
              type="datetime-local"
              value={endsAt}
              onChange={(changeEvent) => setEndsAt(changeEvent.target.value)}
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Location" htmlFor="event-location">
            <TextInput
              id="event-location"
              value={location}
              onChange={(changeEvent) => setLocation(changeEvent.target.value)}
              placeholder="Superior Court, Dept. 12"
            />
          </Field>
          <Field label="Judge" htmlFor="event-judge">
            <TextInput
              id="event-judge"
              value={judge}
              onChange={(changeEvent) => setJudge(changeEvent.target.value)}
              placeholder="Hon. R. Alvarez"
            />
          </Field>
        </div>
        <Field label="Notes" htmlFor="event-notes">
          <Textarea
            id="event-notes"
            value={notes}
            onChange={(changeEvent) => setNotes(changeEvent.target.value)}
            placeholder="Appearance requirements, filing references…"
          />
        </Field>
        <p className="text-[10px] text-ink-500">
          Scheduled for {startsAt ? formatDate(new Date(startsAt).toISOString()) : '—'}.
        </p>
      </form>
    </Modal>
  );
}
