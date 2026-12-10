import { useState } from 'react';
import type { NavKey } from '../lib/nav';
import {
  useCourtEvents,
  useDashboardSummary,
  useMatters,
  useTasks,
} from '../hooks/usePractice';
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatDateTime,
  messageForError,
  relativeTime,
} from '../lib/format';
import { useWorkspace } from '../lib/workspace';
import { Icon } from './Icon';
import { MatterStatusBadge, TaskStatusBadge } from './modules/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  LoadingBlock,
  SectionHeader,
  StatCard,
  TextInput,
} from './ui';

function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`;
}

export function Dashboard({
  onNavigate,
  onOpenMatter,
}: {
  onNavigate: (key: NavKey) => void;
  onOpenMatter: (matterId: string) => void;
}) {
  const { firm } = useWorkspace();
  const [query, setQuery] = useState('');

  const summary = useDashboardSummary();
  const mattersQuery = useMatters({});
  const eventsQuery = useCourtEvents({ from: new Date().toISOString() });
  const tasksQuery = useTasks({});

  const needle = query.trim().toLowerCase();
  const matters = (mattersQuery.data ?? []).filter((matter) =>
    needle
      ? [matter.title, matter.matter_number, matter.clients?.name].some((value) =>
          value?.toLowerCase().includes(needle),
        )
      : true,
  );

  const events = (eventsQuery.data ?? [])
    .filter((event) => new Date(event.starts_at).getTime() >= Date.now() - 86_400_000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 5);

  const dueTasks = (tasksQuery.data ?? [])
    .filter((task) => task.status !== 'done' && task.status !== 'cancelled' && task.due_at)
    .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''))
    .slice(0, 5);

  const stats = summary.data;
  const pending = summary.isPending || mattersQuery.isPending;

  return (
    <div className="animate-rise space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {pending && !stats ? (
          <>
            {[0, 1, 2, 3].map((key) => (
              <div
                key={key}
                className="h-[126px] animate-pulse rounded-xl border border-white/5 bg-ink-900/60"
              />
            ))}
          </>
        ) : (
          <>
            <StatCard
              label="Active matters"
              value={stats?.openMatters ?? 0}
              detail={`${stats?.clients ?? 0} clients in ${firm?.name ?? 'this firm'}`}
              tone="brass"
            />
            <StatCard
              label="Unbilled time"
              value={formatHours(stats?.unbilledMinutes ?? 0)}
              detail={`${formatCurrency(stats?.unbilledCents ?? 0, stats?.currency ?? 'USD')} draft & submitted`}
              tone="sage"
            />
            <StatCard
              label="Outstanding"
              value={formatCurrency(stats?.outstandingCents ?? 0, stats?.currency ?? 'USD')}
              detail="Unpaid balance on draft & sent invoices"
              tone="brass"
            />
            <StatCard
              label="Open tasks"
              value={stats?.openTasks ?? 0}
              detail={`${stats?.overdueTasks ?? 0} overdue · ${stats?.upcomingEvents ?? 0} upcoming events`}
              tone="neutral"
            />
          </>
        )}
      </section>

      {summary.error && <ErrorNotice message={messageForError(summary.error)} />}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <SectionHeader
            eyebrow="Files"
            title="Recent matters"
            description="Live matters visible to you through row-level security."
            actions={
              <div className="flex items-center gap-2">
                <label className="relative">
                  <span className="sr-only">Search matters</span>
                  <Icon
                    name="search"
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
                  />
                  <TextInput
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search matters"
                    className="w-40 py-1.5 pl-8 sm:w-52"
                  />
                </label>
                <Button onClick={() => onNavigate('matters')}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  Matter
                </Button>
              </div>
            }
          />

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
              title={needle ? 'No matters match your search' : 'No matters yet'}
              message={
                needle
                  ? 'Try a different title, reference number or client name.'
                  : 'Register the first matter to start tracking tasks, events and documents.'
              }
              action={
                !needle ? (
                  <Button onClick={() => onNavigate('matters')}>Open matters</Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-white/5">
              {matters.slice(0, 6).map((matter) => (
                <li key={matter.id}>
                  <button
                    type="button"
                    onClick={() => onOpenMatter(matter.id)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink-100">{matter.title}</p>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-ink-500">
                        {matter.matter_number} · {matter.clients?.name ?? 'Client unavailable'}
                      </p>
                    </div>
                    <Badge tone="neutral">{matter.practice_area ?? 'General'}</Badge>
                    <MatterStatusBadge status={matter.status} />
                    <span className="hidden w-24 shrink-0 text-right text-[11px] text-ink-500 sm:block">
                      {relativeTime(matter.updated_at)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-white/5 px-5 py-3">
            <button
              type="button"
              onClick={() => onNavigate('matters')}
              className="flex items-center gap-1.5 text-xs font-medium text-brass-300 transition hover:text-brass-200"
            >
              Open matters module
              <Icon name="arrow" className="h-3.5 w-3.5" />
            </button>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <SectionHeader
              title="Upcoming"
              actions={<Icon name="clock" className="h-4 w-4 text-ink-500" />}
            />
            {eventsQuery.isPending ? (
              <LoadingBlock label="Loading calendar…" />
            ) : eventsQuery.error ? (
              <div className="p-4">
                <ErrorNotice message={messageForError(eventsQuery.error)} />
              </div>
            ) : events.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-xs text-ink-400">No upcoming court dates or deadlines.</p>
                <Button
                  variant="secondary"
                  className="mt-3"
                  onClick={() => onNavigate('calendar')}
                >
                  Open calendar
                </Button>
              </div>
            ) : (
              <ul className="divide-y divide-white/5">
                {events.map((event) => {
                  const inDays = daysUntil(event.starts_at);
                  return (
                    <li key={event.id} className="flex gap-3 px-5 py-3">
                      <span
                        className={`w-12 shrink-0 pt-0.5 text-[11px] font-medium ${
                          inDays !== null && inDays <= 2 ? 'text-red-300' : 'text-brass-400'
                        }`}
                      >
                        {formatDate(event.starts_at)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink-100">{event.title}</p>
                        <p className="truncate text-[10px] text-ink-500">
                          {event.matters?.matter_number ?? 'Matter'} ·{' '}
                          {event.matters?.title ?? 'Unavailable'}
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
              title="Tasks due"
              actions={
                <button
                  type="button"
                  onClick={() => onNavigate('tasks')}
                  className="text-[10px] uppercase tracking-[0.14em] text-ink-500 hover:text-ink-200"
                >
                  View all
                </button>
              }
            />
            {tasksQuery.isPending ? (
              <LoadingBlock label="Loading tasks…" />
            ) : tasksQuery.error ? (
              <div className="p-4">
                <ErrorNotice message={messageForError(tasksQuery.error)} />
              </div>
            ) : dueTasks.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-ink-500">
                No tasks with a due date.
              </div>
            ) : (
              <ul className="divide-y divide-white/5">
                {dueTasks.map((task) => {
                  const overdue =
                    task.due_at !== null && new Date(task.due_at).getTime() < Date.now();
                  return (
                    <li key={task.id} className="px-5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-medium text-ink-100">{task.title}</p>
                        <TaskStatusBadge status={task.status} />
                      </div>
                      <p
                        className={`mt-0.5 text-[10px] ${
                          overdue ? 'text-red-300' : 'text-ink-500'
                        }`}
                      >
                        {overdue ? 'Overdue · ' : 'Due '}
                        {formatDateTime(task.due_at)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
