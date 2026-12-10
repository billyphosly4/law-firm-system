import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskStatus,
} from '@lexflow/shared';
import {
  useCreateTask,
  useDeleteTask,
  useMatters,
  useTasks,
  useToggleTask,
  useUpdateTask,
} from '../../hooks/usePractice';
import type { TaskWithRelations } from '../../lib/database';
import {
  daysUntil,
  formatDate,
  messageForError,
  relativeTime,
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
  Textarea,
  TextInput,
} from '../ui';
import { TaskPriorityBadge, TaskStatusBadge } from './shared';

type StatusFilter = TaskStatus | 'all';

export function TasksModule() {
  const { can, members, userId } = useWorkspace();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [assigneeId, setAssigneeId] = useState('');
  const [matterId, setMatterId] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TaskWithRelations | null>(null);

  const mattersQuery = useMatters({});
  const tasksQuery = useTasks({
    status,
    assigneeId: assigneeId || null,
    matterId: matterId || null,
    search,
  });
  const toggleTask = useToggleTask();
  const deleteTask = useDeleteTask();

  const tasks = tasksQuery.data ?? [];
  const matters = mattersQuery.data ?? [];
  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member])),
    [members],
  );

  function canEdit(task: TaskWithRelations): boolean {
    return (
      can('tasks.manage') ||
      can('tasks.update_assigned') ||
      task.assigned_to === userId ||
      task.created_by === userId
    );
  }

  function remove(task: TaskWithRelations): void {
    if (!window.confirm(`Delete “${task.title}”?`)) return;
    deleteTask.mutate(task.id);
  }

  return (
    <div className="animate-rise space-y-5">
      <Card>
        <SectionHeader
          eyebrow="Work queue"
          title="Tasks & deadlines"
          description="Assign work to matter teams, filter by owner and keep due dates in view."
          actions={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={!can('tasks.create')}
              title={can('tasks.create') ? undefined : 'Your role cannot create tasks'}
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              New task
            </Button>
          }
        />

        <div className="grid gap-2 border-b border-white/5 px-5 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative">
            <span className="sr-only">Search tasks</span>
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
            />
            <TextInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tasks"
              className="pl-8"
            />
          </label>
          <Select value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="all">All statuses</option>
            {TASK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {TASK_STATUS_LABELS[value]}
              </option>
            ))}
          </Select>
          <Select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
            <option value="">Anyone</option>
            {members.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.profiles?.full_name ?? 'Unnamed member'}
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
        </div>

        {tasksQuery.isPending ? (
          <LoadingBlock label="Loading tasks…" />
        ) : tasksQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(tasksQuery.error)}
              onRetry={() => void tasksQuery.refetch()}
            />
          </div>
        ) : tasks.length === 0 ? (
          <EmptyState
            icon="tasks"
            title="Nothing on the queue"
            message="Create a task or adjust the filters to see work assigned to the firm."
          />
        ) : (
          <ul className="divide-y divide-white/5">
            {tasks.map((task) => {
              const dueIn = daysUntil(task.due_at);
              const overdue =
                task.status !== 'done' && task.status !== 'cancelled' && dueIn !== null && dueIn < 0;
              const editable = canEdit(task);
              return (
                <li key={task.id} className="flex items-start gap-3 px-5 py-3">
                  <button
                    type="button"
                    aria-label={task.status === 'done' ? 'Reopen task' : 'Mark task done'}
                    onClick={() =>
                      toggleTask.mutate({
                        taskId: task.id,
                        status: task.status === 'done' ? 'todo' : 'done',
                      })
                    }
                    disabled={!editable || toggleTask.isPending}
                    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition ${
                      task.status === 'done'
                        ? 'border-sage-400/50 bg-sage-400/20 text-sage-400'
                        : 'border-ink-600 text-transparent hover:border-brass-400 hover:text-brass-400'
                    } disabled:opacity-50`}
                  >
                    <Icon name="check" className="h-3 w-3" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={`text-sm font-medium ${
                          task.status === 'done' ? 'text-ink-500 line-through' : 'text-ink-100'
                        }`}
                      >
                        {task.title}
                      </p>
                      <TaskStatusBadge status={task.status} />
                      <TaskPriorityBadge priority={task.priority} />
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-ink-500">
                      {task.matters
                        ? `${task.matters.matter_number} · ${task.matters.title}`
                        : 'Firm task'}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-ink-500">
                      <span className={overdue ? 'text-red-300' : undefined}>
                        <Icon name="clock" className="mr-1 inline h-3 w-3" />
                        {task.due_at
                          ? overdue
                            ? `Overdue by ${Math.abs(dueIn ?? 0)}d`
                            : `Due ${formatDate(task.due_at)} (${relativeTime(task.due_at)})`
                          : 'No due date'}
                      </span>
                      <span>
                        <Icon name="user" className="mr-1 inline h-3 w-3" />
                        {task.assigned_to
                          ? (memberById.get(task.assigned_to)?.profiles?.full_name ?? 'Assigned')
                          : 'Unassigned'}
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {editable && (
                      <IconButton
                        name="edit"
                        label={`Edit ${task.title}`}
                        onClick={() => {
                          setEditing(task);
                          setFormOpen(true);
                        }}
                      />
                    )}
                    {(can('tasks.manage') || task.created_by === userId) && (
                      <IconButton
                        name="trash"
                        label={`Delete ${task.title}`}
                        onClick={() => remove(task)}
                        className="hover:text-red-300"
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {(toggleTask.error || deleteTask.error) && (
          <div className="border-t border-white/5 p-4">
            <ErrorNotice message={messageForError(toggleTask.error ?? deleteTask.error)} />
          </div>
        )}
      </Card>

      <TaskFormModal
        open={formOpen}
        task={editing}
        defaultMatterId={matterId || null}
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

export function TaskFormModal({
  open,
  task,
  defaultMatterId,
  matterOptions,
  onClose,
}: {
  open: boolean;
  task: TaskWithRelations | null;
  defaultMatterId?: string | null;
  matterOptions: Array<{ id: string; label: string }>;
  onClose: () => void;
}) {
  const { firmId, members } = useWorkspace();
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [assignedTo, setAssignedTo] = useState('');
  const [matterId, setMatterId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? '');
    setDescription(task?.description ?? '');
    setStatus(task?.status ?? 'todo');
    setPriority(task?.priority ?? 'normal');
    setAssignedTo(task?.assigned_to ?? '');
    setMatterId(task?.matter_id ?? defaultMatterId ?? '');
    setDueAt(toDateTimeLocal(task?.due_at ?? null));
    setError(null);
  }, [open, task, defaultMatterId]);

  const pending = createTask.isPending || updateTask.isPending;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('A task title is required.');
      return;
    }
    if (!task && !firmId) {
      setError('No active firm.');
      return;
    }

    try {
      if (task) {
        await updateTask.mutateAsync({
          taskId: task.id,
          patch: {
            title: title.trim(),
            description: description.trim() || null,
            status,
            priority,
            assigned_to: assignedTo || null,
            due_at: dueAt ? new Date(dueAt).toISOString() : null,
          },
        });
      } else {
        await createTask.mutateAsync({
          firmId: firmId!,
          title: title.trim(),
          description: description.trim() || null,
          status,
          priority,
          assignedTo: assignedTo || null,
          matterId: matterId || null,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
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
      title={task ? 'Edit task' : 'New task'}
      description="Tasks inherit matter access. Assigned members can update their own work."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" disabled={pending}>
            {pending ? 'Saving…' : task ? 'Save changes' : 'Create task'}
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={(event) => void submit(event)} className="space-y-3.5">
        {error && <ErrorNotice message={error} />}
        <Field label="Title" htmlFor="task-title" required>
          <TextInput
            id="task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={300}
            placeholder="File opposition brief"
          />
        </Field>
        <Field label="Matter" htmlFor="task-matter">
          <Select
            id="task-matter"
            value={matterId}
            onChange={(event) => setMatterId(event.target.value)}
            disabled={Boolean(task)}
          >
            <option value="">Firm-level task</option>
            {matterOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status" htmlFor="task-status">
            <Select
              id="task-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as TaskStatus)}
            >
              {TASK_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value.replace(/_/g, ' ')}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="task-priority">
            <Select
              id="task-priority"
              value={priority}
              onChange={(event) => setPriority(event.target.value as TaskPriority)}
            >
              {TASK_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {TASK_PRIORITY_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Assignee" htmlFor="task-assignee">
            <Select
              id="task-assignee"
              value={assignedTo}
              onChange={(event) => setAssignedTo(event.target.value)}
            >
              <option value="">Unassigned</option>
              {members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.profiles?.full_name ?? 'Unnamed member'}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Due" htmlFor="task-due">
            <TextInput
              id="task-due"
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
            />
          </Field>
        </div>
        <Field label="Description" htmlFor="task-description">
          <Textarea
            id="task-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What needs to happen?"
          />
        </Field>
        <div className="flex items-center gap-2 text-[10px] text-ink-500">
          <Badge tone="neutral">
            <Icon name="shield" className="h-3 w-3" />
            RLS enforced
          </Badge>
          Server-side policies decide whether this write is allowed.
        </div>
      </form>
    </Modal>
  );
}
