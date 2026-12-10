import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  INVOICE_STATUSES,
  subscriptionBanner,
  type InvoiceStatus,
  type SubscriptionSummary,
} from '@lexflow/shared';
import {
  useCreateInvoice,
  useDeleteDraftInvoice,
  useInvoices,
  useMatters,
  usePayments,
  useRecordPayment,
  useSetInvoiceStatus,
  useStartCheckout,
  useTimeEntries,
} from '../../hooks/usePractice';
import { invoiceTotals } from '../../lib/api';
import type { InvoiceWithRelations } from '../../lib/database';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  humanFileSize,
  messageForError,
  toDateInput,
} from '../../lib/format';
import { getDesktopBridge } from '../../lib/bridge';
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
import { InvoiceStatusBadge } from './shared';
import { UsageMeter } from '../workspace';

type StatusFilter = InvoiceStatus | 'all';

const PAYMENT_METHODS = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'check', label: 'Check' },
  { value: 'cash', label: 'Cash' },
  { value: 'card_terminal', label: 'Card terminal' },
  { value: 'other', label: 'Other' },
] as const;

type PaymentMethod = (typeof PAYMENT_METHODS)[number]['value'];

const SUBSCRIPTION_TONES = {
  active: 'success',
  trial: 'info',
  past_due: 'warning',
  grace_period: 'warning',
  suspended: 'danger',
  cancelled: 'danger',
  expired: 'danger',
  none: 'neutral',
} as const;

export function BillingModule() {
  const { can, subscription } = useWorkspace();
  const invoicesQuery = useInvoices();
  const paymentsQuery = usePayments();
  const mattersQuery = useMatters({});

  const [filter, setFilter] = useState<StatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<{
    tone: 'success' | 'warning';
    message: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    if (window.location.pathname === '/billing/success') {
      return {
        tone: 'success',
        message:
          'Stripe Checkout completed. Invoices update automatically as soon as the signed webhook settles.',
      };
    }
    if (window.location.pathname === '/billing/cancelled') {
      return {
        tone: 'warning',
        message: 'Stripe Checkout was cancelled. No payment was collected.',
      };
    }
    return null;
  });

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname === '/billing/success' ||
        window.location.pathname === '/billing/cancelled')
    ) {
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const invoices = invoicesQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const matters = mattersQuery.data ?? [];
  const visible = filter === 'all' ? invoices : invoices.filter((row) => row.status === filter);
  const selected = invoices.find((invoice) => invoice.id === selectedId) ?? null;

  const nextNumber = useMemo(() => {
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;
    const max = invoices
      .map((invoice) => invoice.number)
      .filter((number) => number.startsWith(prefix))
      .map((number) => Number.parseInt(number.slice(prefix.length), 10))
      .filter((value) => Number.isFinite(value))
      .reduce((highest, value) => Math.max(highest, value), 0);
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }, [invoices]);

  const outstanding = invoices
    .filter((invoice) => invoice.status === 'sent' || invoice.status === 'draft')
    .reduce(
      (total, invoice) => total + invoiceTotals(invoice, invoice.payments).remainingCents,
      0,
    );
  const defaultCurrency = invoices[0]?.currency ?? 'USD';

  return (
    <div className="animate-rise space-y-5">
      {checkoutNotice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            checkoutNotice.tone === 'success'
              ? 'border-sage-400/25 bg-sage-400/[0.08] text-sage-200'
              : 'border-brass-400/30 bg-brass-400/[0.08] text-brass-200'
          }`}
          role="status"
        >
          <span>{checkoutNotice.message}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                void invoicesQuery.refetch();
                void paymentsQuery.refetch();
              }}
            >
              Refresh
            </Button>
            <IconButton
              name="close"
              label="Dismiss notice"
              onClick={() => setCheckoutNotice(null)}
            />
          </div>
        </div>
      )}

      <SubscriptionCard subscription={subscription} />

      <Card>
        <SectionHeader
          eyebrow="Accounts receivable"
          title="Invoices & payments"
          description="Draft line items, send invoices and record settled payments. Stripe keys stay inside Edge Functions."
          actions={
            <Button
              onClick={() => setCreateOpen(true)}
              disabled={!can('billing.manage')}
              title={can('billing.manage') ? undefined : 'Your role cannot manage billing'}
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              New invoice
            </Button>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 px-5 py-3">
          <Tabs
            tabs={[
              { key: 'all', label: 'All', count: invoices.length },
              ...INVOICE_STATUSES.map((status) => ({
                key: status,
                label: status.charAt(0).toUpperCase() + status.slice(1),
                count: invoices.filter((invoice) => invoice.status === status).length,
              })),
            ]}
            value={filter}
            onChange={(value) => setFilter(value as StatusFilter)}
          />
          <div className="flex items-center gap-3 text-[11px] text-ink-500">
            <span>
              Outstanding{' '}
              <span className="font-semibold text-brass-300">
                {formatCurrency(outstanding, defaultCurrency)}
              </span>
            </span>
          </div>
        </div>

        {invoicesQuery.isPending ? (
          <LoadingBlock label="Loading invoices…" />
        ) : invoicesQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(invoicesQuery.error)}
              onRetry={() => void invoicesQuery.refetch()}
            />
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon="billing"
            title="No invoices in this view"
            message="Create an invoice from a matter, or change the status filter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.14em] text-ink-500">
                  <th className="px-5 py-2.5 font-medium">Invoice</th>
                  <th className="px-3 py-2.5 font-medium">Matter</th>
                  <th className="px-3 py-2.5 font-medium">Issued</th>
                  <th className="px-3 py-2.5 text-right font-medium">Total</th>
                  <th className="px-3 py-2.5 text-right font-medium">Balance</th>
                  <th className="px-5 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {visible.map((invoice) => {
                  const { remainingCents } = invoiceTotals(invoice, invoice.payments);
                  return (
                    <tr
                      key={invoice.id}
                      onClick={() => setSelectedId(invoice.id)}
                      className="cursor-pointer transition hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3">
                        <p className="font-mono text-xs text-ink-100">{invoice.number}</p>
                        <p className="text-[10px] text-ink-500">{invoice.invoice_items.length} items</p>
                      </td>
                      <td className="max-w-[220px] px-3 py-3">
                        <p className="truncate text-[11px] text-ink-300">
                          {invoice.matters?.matter_number ?? '—'}
                        </p>
                        <p className="truncate text-[10px] text-ink-500">
                          {invoice.matters?.title ?? 'Matter unavailable'}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-[11px] text-ink-400">
                        {invoice.issued_on ? formatDate(invoice.issued_on) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-ink-200">
                        {formatCurrency(invoice.total_cents, invoice.currency)}
                      </td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-ink-300">
                        {formatCurrency(remainingCents, invoice.currency)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <InvoiceStatusBadge status={invoice.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <SectionHeader
          eyebrow="Ledger"
          title="Payments"
          description="Settled invoice and subscription payments recorded server-side via Stripe webhooks or the record-payment Edge Function."
          actions={<Badge tone="neutral">{payments.length}</Badge>}
        />
        {paymentsQuery.isPending ? (
          <LoadingBlock label="Loading payments…" />
        ) : paymentsQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(paymentsQuery.error)}
              onRetry={() => void paymentsQuery.refetch()}
            />
          </div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon="billing"
            title="No payments recorded"
            message="Payments settled through Stripe Checkout or recorded manually will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.14em] text-ink-500">
                  <th className="px-5 py-2.5 font-medium">Description</th>
                  <th className="px-3 py-2.5 font-medium">Scope</th>
                  <th className="px-3 py-2.5 font-medium">Provider</th>
                  <th className="px-3 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3 text-xs text-ink-200">
                      {payment.description ?? 'Payment'}
                    </td>
                    <td className="px-3 py-3 text-[11px] text-ink-400">
                      {payment.invoice_id ? 'Invoice' : 'Subscription'}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-ink-400">
                      {payment.provider}
                    </td>
                    <td className="px-3 py-3 text-[11px] text-ink-400">
                      {formatDateTime(payment.paid_at ?? payment.created_at)}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        tone={
                          payment.status === 'succeeded'
                            ? 'success'
                            : payment.status === 'failed' || payment.status === 'cancelled'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {payment.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right text-xs tabular-nums text-ink-100">
                      {formatCurrency(payment.amount_cents, payment.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <InvoiceCreateModal
        open={createOpen}
        defaultNumber={nextNumber}
        matters={matters.map((matter) => ({
          id: matter.id,
          label: `${matter.matter_number} — ${matter.title}`,
        }))}
        onClose={() => setCreateOpen(false)}
        onCreated={(invoiceId) => {
          setCreateOpen(false);
          setSelectedId(invoiceId);
        }}
      />

      <InvoiceDetailModal invoice={selected} onClose={() => setSelectedId(null)} />
    </div>
  );
}

function SubscriptionCard({ subscription }: { subscription: SubscriptionSummary | null }) {
  const status = subscription?.status ?? 'none';
  const banner = subscriptionBanner(status);
  const features = Object.entries(subscription?.features ?? {})
    .filter(([, value]) => value === true)
    .map(([key]) => key.replace(/_/g, ' '));

  return (
    <Card>
      <SectionHeader
        eyebrow="Firm subscription"
        title={subscription?.planName ? `${subscription.planName} plan` : 'No plan attached'}
        description={banner.message}
        actions={<Badge tone={SUBSCRIPTION_TONES[status]}>{status.replace(/_/g, ' ')}</Badge>}
      />
      <div className="grid gap-5 p-5 lg:grid-cols-3">
        <div className="space-y-2 text-xs">
          <Row label="Status" value={banner.title} />
          <Row
            label="Current period"
            value={
              subscription?.period.start && subscription.period.end
                ? `${formatDate(subscription.period.start)} – ${formatDate(subscription.period.end)}`
                : '—'
            }
          />
          <Row label="Trial ends" value={formatDate(subscription?.trialEndsAt)} />
          <Row label="Grace ends" value={formatDate(subscription?.graceEndsAt)} />
        </div>
        <div className="space-y-3">
          <UsageMeter
            label="Members"
            used={subscription?.usage.members ?? 0}
            limit={subscription?.limits.seats ?? null}
            format={(value) => String(value)}
          />
          <UsageMeter
            label="Document storage"
            used={subscription?.usage.storageBytes ?? 0}
            limit={subscription?.limits.storageBytes ?? null}
            format={humanFileSize}
          />
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Included features</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {features.length === 0 ? (
              <Badge tone="danger">No paid features</Badge>
            ) : (
              features.map((feature) => (
                <Badge key={feature} tone="brass">
                  {feature}
                </Badge>
              ))
            )}
          </div>
          {!banner.allowsPaidActions && (
            <p className="mt-3 text-[10px] leading-relaxed text-red-300">
              Paid actions are locked. Documents and billing remain readable to authorised
              members, but new writes require an active plan.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/5 pb-1.5">
      <span className="text-ink-500">{label}</span>
      <span className="text-right text-ink-200">{value}</span>
    </div>
  );
}

interface DraftItem {
  key: string;
  description: string;
  quantity: string;
  unit: string;
}

function newDraftItem(): DraftItem {
  return {
    key: crypto.randomUUID(),
    description: '',
    quantity: '1',
    unit: '0.00',
  };
}

function InvoiceCreateModal({
  open,
  defaultNumber,
  matters,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultNumber: string;
  matters: Array<{ id: string; label: string }>;
  onClose: () => void;
  onCreated: (invoiceId: string) => void;
}) {
  const { can, firmId } = useWorkspace();
  const createInvoice = useCreateInvoice();

  const [number, setNumber] = useState(defaultNumber);
  const [matterId, setMatterId] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [tax, setTax] = useState('0.00');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftItem[]>([newDraftItem()]);
  const [selectedTimeIds, setSelectedTimeIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const timeQuery = useTimeEntries(matterId ? { matterId } : {});
  const unbilledTime = useMemo(
    () =>
      (timeQuery.data ?? []).filter(
        (entry) =>
          entry.matter_id === matterId &&
          entry.billable &&
          !entry.invoice_id &&
          (entry.status === 'submitted' || entry.status === 'draft'),
      ),
    [timeQuery.data, matterId],
  );

  useEffect(() => {
    if (!open) return;
    setNumber(defaultNumber);
    setMatterId(matters[0]?.id ?? '');
    setIssuedOn(new Date().toISOString().slice(0, 10));
    setDueOn('');
    setTax('0.00');
    setNotes('');
    setItems([newDraftItem()]);
    setSelectedTimeIds([]);
    setError(null);
  }, [open, defaultNumber, matters]);

  const subtotalCents = items.reduce((total, item) => {
    const quantity = Number.parseFloat(item.quantity) || 0;
    const unit = Math.round((Number.parseFloat(item.unit) || 0) * 100);
    return total + Math.round(quantity * unit);
  }, 0);
  const taxCents = Math.max(0, Math.round((Number.parseFloat(tax) || 0) * 100));

  function updateItem(key: string, patch: Partial<DraftItem>): void {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  function toggleTimeEntry(entryId: string): void {
    setSelectedTimeIds((current) =>
      current.includes(entryId)
        ? current.filter((id) => id !== entryId)
        : [...current, entryId],
    );
  }

  function importSelectedTime(): void {
    const chosen = unbilledTime.filter((entry) => selectedTimeIds.includes(entry.id));
    if (chosen.length === 0) return;
    const imported: DraftItem[] = chosen.map((entry) => ({
      key: crypto.randomUUID(),
      description: entry.narrative,
      quantity: (entry.minutes / 60).toFixed(2),
      unit: (entry.rate_cents / 100).toFixed(2),
    }));
    setItems((current) => {
      const nonEmpty = current.filter((item) => item.description.trim().length > 0);
      return [...nonEmpty, ...imported];
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!firmId) {
      setError('No active firm.');
      return;
    }
    if (!matterId) {
      setError('Choose the matter this invoice belongs to.');
      return;
    }
    if (!number.trim()) {
      setError('An invoice number is required.');
      return;
    }

    const validItems = items
      .map((item) => ({
        description: item.description.trim(),
        quantity: Number.parseFloat(item.quantity) || 0,
        unitAmountCents: Math.round((Number.parseFloat(item.unit) || 0) * 100),
      }))
      .filter((item) => item.description.length > 0 && item.quantity > 0);

    if (validItems.length === 0) {
      setError('Add at least one line item with a description and quantity.');
      return;
    }

    try {
      const invoice = await createInvoice.mutateAsync({
        firmId,
        matterId,
        number: number.trim(),
        issuedOn: issuedOn || null,
        dueOn: dueOn || null,
        taxCents,
        notes: notes.trim() || null,
        items: validItems,
        timeEntryIds: can('time.manage') ? selectedTimeIds : undefined,
      });
      onCreated(invoice.id);
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="New invoice"
      description="Totals are recomputed by the database from the line items, so the stored amount always matches the arithmetic."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={createInvoice.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="invoice-form" disabled={createInvoice.isPending}>
            {createInvoice.isPending ? 'Creating…' : 'Create draft'}
          </Button>
        </>
      }
    >
      <form id="invoice-form" onSubmit={(event) => void submit(event)} className="space-y-4">
        {error && <ErrorNotice message={error} />}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Invoice number" htmlFor="invoice-number" required>
            <TextInput
              id="invoice-number"
              value={number}
              onChange={(event) => setNumber(event.target.value)}
              maxLength={80}
              required
            />
          </Field>
          <Field label="Matter" htmlFor="invoice-matter" required>
            <Select
              id="invoice-matter"
              value={matterId}
              onChange={(event) => {
                setMatterId(event.target.value);
                setSelectedTimeIds([]);
              }}
              required
            >
              <option value="">Select a matter</option>
              {matters.map((matter) => (
                <option key={matter.id} value={matter.id}>
                  {matter.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {matterId && unbilledTime.length > 0 && (
          <div className="rounded-lg border border-ink-700 bg-ink-950/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-ink-200">
                Unbilled time on this matter ({unbilledTime.length})
              </p>
              <Button
                variant="secondary"
                disabled={selectedTimeIds.length === 0}
                onClick={importSelectedTime}
              >
                Import selected ({selectedTimeIds.length})
              </Button>
            </div>
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto">
              {unbilledTime.map((entry) => {
                const checked = selectedTimeIds.includes(entry.id);
                return (
                  <li key={entry.id}>
                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-white/5 px-2.5 py-1.5 text-[11px] hover:bg-white/[0.02]">
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTimeEntry(entry.id)}
                          className="h-3.5 w-3.5 accent-[var(--color-brass-400)]"
                        />
                        <span className="truncate text-ink-200">{entry.narrative}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-400">
                        {(entry.minutes / 60).toFixed(2)}h ·{' '}
                        {formatCurrency(Math.round((entry.minutes / 60) * entry.rate_cents))}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Issued" htmlFor="invoice-issued">
            <TextInput
              id="invoice-issued"
              type="date"
              value={toDateInput(issuedOn)}
              onChange={(event) => setIssuedOn(event.target.value)}
            />
          </Field>
          <Field label="Due" htmlFor="invoice-due">
            <TextInput
              id="invoice-due"
              type="date"
              value={toDateInput(dueOn)}
              onChange={(event) => setDueOn(event.target.value)}
            />
          </Field>
          <Field label="Tax" htmlFor="invoice-tax">
            <TextInput
              id="invoice-tax"
              type="number"
              min="0"
              step="0.01"
              value={tax}
              onChange={(event) => setTax(event.target.value)}
            />
          </Field>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[11px] font-medium text-ink-300">Line items</p>
            <Button variant="secondary" onClick={() => setItems((current) => [...current, newDraftItem()])}>
              <Icon name="plus" className="h-3 w-3" />
              Add line
            </Button>
          </div>
          <div className="space-y-2">
            {items.map((item) => {
              const quantity = Number.parseFloat(item.quantity) || 0;
              const unitCents = Math.round((Number.parseFloat(item.unit) || 0) * 100);
              const amount = Math.round(quantity * unitCents);
              return (
                <div key={item.key} className="grid grid-cols-[minmax(0,1fr)_64px_96px_88px_28px] items-end gap-2">
                  <Field label="Description">
                    <TextInput
                      value={item.description}
                      onChange={(event) => updateItem(item.key, { description: event.target.value })}
                      placeholder="Legal services"
                    />
                  </Field>
                  <Field label="Qty">
                    <TextInput
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={item.quantity}
                      onChange={(event) => updateItem(item.key, { quantity: event.target.value })}
                    />
                  </Field>
                  <Field label="Unit">
                    <TextInput
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.unit}
                      onChange={(event) => updateItem(item.key, { unit: event.target.value })}
                    />
                  </Field>
                  <Field label="Amount">
                    <div className="rounded-lg border border-ink-700 bg-ink-900 px-2 py-2 text-right text-xs tabular-nums text-ink-300">
                      {formatCurrency(amount)}
                    </div>
                  </Field>
                  <IconButton
                    name="close"
                    label="Remove line"
                    onClick={() =>
                      setItems((current) =>
                        current.length === 1
                          ? [newDraftItem()]
                          : current.filter((row) => row.key !== item.key),
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-700 bg-ink-950/60 px-3.5 py-3">
          <div className="text-[11px] text-ink-400">
            Subtotal {formatCurrency(subtotalCents)} · Tax {formatCurrency(taxCents)}
          </div>
          <p className="font-display text-xl text-ink-50">{formatCurrency(subtotalCents + taxCents)}</p>
        </div>

        <Field label="Notes" htmlFor="invoice-notes">
          <Textarea
            id="invoice-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Payment terms, purchase order, billing contact…"
          />
        </Field>
      </form>
    </Modal>
  );
}

function InvoiceDetailModal({
  invoice,
  onClose,
}: {
  invoice: InvoiceWithRelations | null;
  onClose: () => void;
}) {
  const { can } = useWorkspace();
  const recordPayment = useRecordPayment();
  const setStatus = useSetInvoiceStatus();
  const deleteDraft = useDeleteDraftInvoice();
  const checkout = useStartCheckout();

  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setNotice(null);
    setReference('');
    setMethod('bank_transfer');
    if (invoice) {
      const { remainingCents } = invoiceTotals(invoice, invoice.payments);
      setAmount((remainingCents / 100).toFixed(2));
    } else {
      setAmount('');
    }
  }, [invoice]);

  if (!invoice) return null;

  const canManage = can('billing.manage');
  const { paidCents, remainingCents } = invoiceTotals(invoice, invoice.payments);

  async function submitPayment(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!invoice) return;
    const cents = Math.round((Number.parseFloat(amount) || 0) * 100);
    if (cents <= 0) {
      setError('Enter a payment amount greater than zero.');
      return;
    }
    if (cents > remainingCents) {
      setError(`Payment exceeds the remaining balance of ${formatCurrency(remainingCents)}.`);
      return;
    }

    try {
      const result = await recordPayment.mutateAsync({
        invoiceId: invoice.id,
        amountCents: cents,
        method,
        reference: reference.trim() || null,
        idempotencyKey: crypto.randomUUID(),
      });
      if (result.duplicate) {
        setNotice('This payment was already recorded (idempotent replay).');
      } else {
        setNotice(
          result.invoiceStatus === 'paid'
            ? 'Payment recorded. The invoice is now paid in full.'
            : `Payment recorded. ${formatCurrency(result.remainingCents, invoice.currency)} remains.`,
        );
      }
      setReference('');
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  async function collectWithStripe(): Promise<void> {
    if (!invoice) return;
    setError(null);
    try {
      const { url } = await checkout.mutateAsync(invoice.id);
      const bridge = getDesktopBridge();
      if (bridge) {
        await bridge.shell.openExternal(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`Invoice ${invoice.number}`}
      description={`${invoice.matters?.matter_number ?? 'Matter'} · ${invoice.matters?.title ?? ''}`}
      footer={
        <>
          {canManage && invoice.status === 'draft' && (
            <Button
              variant="secondary"
              onClick={() => setStatus.mutate({ invoiceId: invoice.id, status: 'sent' })}
              disabled={setStatus.isPending}
            >
              Mark sent
            </Button>
          )}
          {canManage && invoice.status !== 'paid' && invoice.status !== 'void' && (
            <Button
              variant="secondary"
              onClick={() => void collectWithStripe()}
              disabled={checkout.isPending}
            >
              <Icon name="billing" className="h-3.5 w-3.5" />
              {checkout.isPending ? 'Opening…' : 'Collect via Stripe'}
            </Button>
          )}
          {canManage && invoice.status === 'draft' && invoice.payments.length === 0 && (
            <Button
              variant="danger"
              onClick={() => {
                if (!window.confirm(`Delete draft invoice ${invoice.number}?`)) return;
                deleteDraft.mutate(invoice.id, { onSuccess: onClose });
              }}
              disabled={deleteDraft.isPending}
            >
              Delete draft
            </Button>
          )}
          {canManage && invoice.status !== 'paid' && invoice.status !== 'void' && (
            <Button
              variant="danger"
              onClick={() => setStatus.mutate({ invoiceId: invoice.id, status: 'void' })}
              disabled={setStatus.isPending}
            >
              Void
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <Metric label="Total" value={formatCurrency(invoice.total_cents, invoice.currency)} />
          <Metric label="Paid" value={formatCurrency(paidCents, invoice.currency)} />
          <Metric label="Balance" value={formatCurrency(remainingCents, invoice.currency)} />
          <div>
            <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">Status</p>
            <div className="mt-1.5">
              <InvoiceStatusBadge status={invoice.status} />
            </div>
          </div>
        </div>

        <div className="grid gap-3 text-[11px] text-ink-400 sm:grid-cols-3">
          <span>Issued {invoice.issued_on ? formatDate(invoice.issued_on) : '—'}</span>
          <span>Due {invoice.due_on ? formatDate(invoice.due_on) : '—'}</span>
          <span>Paid {invoice.paid_at ? formatDateTime(invoice.paid_at) : '—'}</span>
        </div>

        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Line items</p>
          <ul className="mt-2 divide-y divide-white/5 rounded-lg border border-ink-700">
            {invoice.invoice_items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs text-ink-200">{item.description}</p>
                  <p className="text-[10px] text-ink-500">
                    {item.quantity} × {formatCurrency(item.unit_amount_cents, invoice.currency)}
                  </p>
                </div>
                <p className="shrink-0 text-xs tabular-nums text-ink-200">
                  {formatCurrency(item.amount_cents, invoice.currency)}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Payments</p>
          {invoice.payments.length === 0 ? (
            <p className="mt-2 text-xs text-ink-500">No payments recorded.</p>
          ) : (
            <ul className="mt-2 divide-y divide-white/5 rounded-lg border border-ink-700">
              {invoice.payments.map((payment) => (
                <li key={payment.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-ink-200">
                      {payment.description ?? 'Payment'}
                    </p>
                    <p className="text-[10px] text-ink-500">
                      {payment.provider} · {payment.status} ·{' '}
                      {formatDateTime(payment.paid_at ?? payment.created_at)}
                    </p>
                  </div>
                  <p className="shrink-0 text-xs tabular-nums text-ink-200">
                    {formatCurrency(payment.amount_cents, payment.currency)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {canManage && remainingCents > 0 && invoice.status !== 'void' && (
          <form
            onSubmit={(event) => void submitPayment(event)}
            className="rounded-lg border border-ink-700 bg-ink-950/60 p-3.5"
          >
            <p className="text-[11px] font-medium text-ink-300">Record a payment</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[110px_140px_minmax(0,1fr)_auto]">
              <Field label="Amount">
                <TextInput
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </Field>
              <Field label="Method">
                <Select
                  value={method}
                  onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference">
                <TextInput
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Check #, transfer ref"
                  maxLength={120}
                />
              </Field>
              <div className="flex items-end">
                <Button type="submit" disabled={recordPayment.isPending}>
                  {recordPayment.isPending ? 'Saving…' : 'Record'}
                </Button>
              </div>
            </div>
            <p className="mt-1.5 text-[10px] text-ink-500">
              Posted through the <span className="font-mono">record-payment</span> Edge Function
              with a per-request idempotency key. The service role never reaches the client.
            </p>
          </form>
        )}

        {notice && (
          <div className="rounded-lg border border-sage-400/25 bg-sage-400/[0.07] px-3.5 py-2.5 text-[11px] text-sage-300">
            {notice}
          </div>
        )}
        {error && <ErrorNotice message={error} />}
        {(setStatus.error || checkout.error || deleteDraft.error) && (
          <ErrorNotice
            message={messageForError(setStatus.error ?? checkout.error ?? deleteDraft.error)}
          />
        )}
      </div>
    </Modal>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/60 px-3 py-2">
      <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">{label}</p>
      <p className="mt-1 text-sm tabular-nums text-ink-100">{value}</p>
    </div>
  );
}
