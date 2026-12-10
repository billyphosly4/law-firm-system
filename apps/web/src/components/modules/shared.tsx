import {
  INVOICE_STATUS_LABELS,
  MATTER_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type InvoiceStatus,
  type MatterStatus,
  type TaskPriority,
  type TaskStatus,
} from '@lexflow/shared';
import { Badge, type BadgeTone } from '../ui';

const MATTER_TONES: Record<MatterStatus, BadgeTone> = {
  open: 'success',
  pending: 'warning',
  closed: 'neutral',
  archived: 'neutral',
};

const TASK_TONES: Record<TaskStatus, BadgeTone> = {
  todo: 'neutral',
  in_progress: 'info',
  blocked: 'danger',
  done: 'success',
  cancelled: 'neutral',
};

const PRIORITY_TONES: Record<TaskPriority, BadgeTone> = {
  low: 'neutral',
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
};

const INVOICE_TONES: Record<InvoiceStatus, BadgeTone> = {
  draft: 'neutral',
  sent: 'info',
  paid: 'success',
  void: 'danger',
};

export function MatterStatusBadge({ status }: { status: MatterStatus }) {
  return <Badge tone={MATTER_TONES[status]}>{MATTER_STATUS_LABELS[status]}</Badge>;
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <Badge tone={TASK_TONES[status]}>{TASK_STATUS_LABELS[status]}</Badge>;
}

export function TaskPriorityBadge({ priority }: { priority: TaskPriority }) {
  return <Badge tone={PRIORITY_TONES[priority]}>{TASK_PRIORITY_LABELS[priority]}</Badge>;
}

export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return <Badge tone={INVOICE_TONES[status]}>{INVOICE_STATUS_LABELS[status]}</Badge>;
}

const EVENT_TONES: Record<string, BadgeTone> = {
  hearing: 'brass',
  deadline: 'danger',
  deposition: 'info',
  meeting: 'neutral',
  filing: 'warning',
};

export function EventTypeBadge({ type }: { type: string }) {
  return <Badge tone={EVENT_TONES[type] ?? 'neutral'}>{type.replace(/_/g, ' ')}</Badge>;
}
