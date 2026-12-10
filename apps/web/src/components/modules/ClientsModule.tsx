import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CLIENT_KINDS, CLIENT_KIND_LABELS, type ClientKind } from '@lexflow/shared';
import {
  useClient,
  useClients,
  useCreateClient,
  useDeleteClient,
  useInvoices,
  useMatters,
  useUpdateClient,
} from '../../hooks/usePractice';
import { invoiceTotals } from '../../lib/api';
import type { ClientRow } from '../../lib/database';
import { formatCurrency, formatDate, messageForError } from '../../lib/format';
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
  Textarea,
  TextInput,
} from '../ui';
import { ConflictCheckPanel } from './ConflictCheck';
import { InvoiceStatusBadge, MatterStatusBadge } from './shared';

type KindFilter = ClientKind | 'all';

function formatAddress(address: Record<string, unknown> | null | undefined): string {
  if (!address) return '—';
  const parts = [
    address.street,
    address.city,
    address.state,
    address.postal_code,
    address.country,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());
  return parts.length > 0 ? parts.join(', ') : '—';
}

export function ClientsModule({ onOpenMatter }: { onOpenMatter: (matterId: string) => void }) {
  const { can, firm } = useWorkspace();
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ClientRow | null>(null);

  const clientsQuery = useClients(search, kindFilter);
  const selectedClientQuery = useClient(selectedClientId);
  const allMattersQuery = useMatters({});
  const invoicesQuery = useInvoices();
  const deleteClient = useDeleteClient();

  const clients = clientsQuery.data ?? [];
  const matters = allMattersQuery.data ?? [];
  const invoices = invoicesQuery.data ?? [];
  const selected =
    clients.find((client) => client.id === selectedClientId) ??
    (selectedClientQuery.data?.id === selectedClientId ? selectedClientQuery.data : null);
  const selectedMatters = selected
    ? matters.filter((matter) => matter.client_id === selected.id)
    : [];
  const selectedMatterIds = new Set(selectedMatters.map((matter) => matter.id));
  const selectedInvoices = selected
    ? invoices.filter((invoice) => selectedMatterIds.has(invoice.matter_id))
    : [];
  const canViewBilling = can('billing.read') || can('billing.read_assigned');

  const mattersByClient = useMemo(() => {
    const map = new Map<string, number>();
    for (const matter of matters) {
      map.set(matter.client_id, (map.get(matter.client_id) ?? 0) + 1);
    }
    return map;
  }, [matters]);

  const canCreate = can('clients.create');
  const canUpdate = can('clients.update');
  const canDelete = can('clients.delete');

  function remove(client: ClientRow): void {
    if (!window.confirm(`Delete “${client.name}”? Matters linked to this client must be removed first.`)) {
      return;
    }
    deleteClient.mutate(client.id, {
      onSuccess: () => {
        setSelectedClientId(null);
      },
    });
  }

  return (
    <div className="animate-rise space-y-5">
      <Card>
        <SectionHeader
          eyebrow="Client directory"
          title="Know who you represent"
          description="Conflict-checked client profiles, contacts and related matters for the active firm."
          actions={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={!canCreate}
              title={canCreate ? undefined : 'Your role cannot create clients'}
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              New client
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-5 py-3">
          <label className="relative flex-1 sm:max-w-xs">
            <span className="sr-only">Search clients</span>
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
            />
            <TextInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email or phone"
              className="pl-8"
            />
          </label>
          <Select
            aria-label="Filter by client kind"
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value as KindFilter)}
            className="w-40"
          >
            <option value="all">All types</option>
            {CLIENT_KINDS.map((value) => (
              <option key={value} value={value}>
                {CLIENT_KIND_LABELS[value]}
              </option>
            ))}
          </Select>
          <p className="text-[11px] text-ink-500">
            {clients.length} {clients.length === 1 ? 'client' : 'clients'}
          </p>
        </div>

        {clientsQuery.isPending ? (
          <LoadingBlock label="Loading clients…" />
        ) : clientsQuery.error ? (
          <div className="p-5">
            <ErrorNotice
              message={messageForError(clientsQuery.error)}
              onRetry={() => void clientsQuery.refetch()}
            />
          </div>
        ) : clients.length === 0 ? (
          <EmptyState
            icon="clients"
            title={search || kindFilter !== 'all' ? 'No clients match your filters' : 'No clients yet'}
            message={
              search || kindFilter !== 'all'
                ? 'Try a different name, email address, phone number or client type.'
                : 'Create the first client profile to start registering matters.'
            }
            action={
              canCreate && !search && kindFilter === 'all' ? (
                <Button onClick={() => setFormOpen(true)}>
                  <Icon name="plus" className="h-3.5 w-3.5" />
                  New client
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-white/5">
            {clients.map((client) => {
              const active = client.id === selectedClientId;
              const count = mattersByClient.get(client.id) ?? 0;
              return (
                <li key={client.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedClientId(client.id)}
                    className={`flex w-full items-center gap-3 px-5 py-3 text-left transition ${
                      active ? 'bg-ink-800/70' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <Avatar
                      name={client.name}
                      className={client.kind === 'company' ? 'rounded-md' : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-ink-100">{client.name}</p>
                        <Badge tone={client.kind === 'company' ? 'brass' : 'neutral'}>
                          {CLIENT_KIND_LABELS[client.kind]}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-ink-500">
                        {[client.email, client.phone].filter(Boolean).join(' · ') ||
                          'No contact details'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[11px] text-ink-300">
                        {count} {count === 1 ? 'matter' : 'matters'}
                      </p>
                      <p className="text-[10px] text-ink-500">Updated {formatDate(client.updated_at)}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <SectionHeader
            title={selected ? selected.name : 'Client profile'}
            description={
              selected
                ? `${CLIENT_KIND_LABELS[selected.kind]} · Last updated ${formatDate(selected.updated_at)}`
                : 'Select a client to see their profile and matters.'
            }
            actions={
              selected ? (
                <>
                  {canUpdate && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditing(selected);
                        setFormOpen(true);
                      }}
                    >
                      <Icon name="edit" className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  )}
                  {canDelete && (
                    <Button variant="danger" onClick={() => remove(selected)}>
                      <Icon name="trash" className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  )}
                </>
              ) : undefined
            }
          />

          {!selected ? (
            <EmptyState
              icon="clients"
              title="No client selected"
              message="Choose a client from the directory to inspect their contact details and matters."
            />
          ) : (
            <div className="space-y-5 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Detail icon="mail" label="Email" value={selected.email ?? '—'} />
                <Detail icon="phone" label="Phone" value={selected.phone ?? '—'} />
              </div>

              <Detail icon="building" label="Address" value={formatAddress(selected.address)} />

              <div>
                <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">Notes</p>
                <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-300">
                  {selected.notes?.trim() || 'No notes recorded.'}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">
                    Related matters
                  </p>
                  <Badge tone="neutral">{selectedMatters.length}</Badge>
                </div>
                {selectedMatters.length === 0 ? (
                  <p className="mt-2 text-xs text-ink-500">
                    No matters registered for this client yet.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-white/5 rounded-lg border border-ink-700">
                    {selectedMatters.map((matter) => (
                      <li key={matter.id} className="flex items-center gap-2 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-ink-200">
                            {matter.title}
                          </p>
                          <p className="font-mono text-[10px] text-ink-500">
                            {matter.matter_number}
                          </p>
                        </div>
                        <MatterStatusBadge status={matter.status} />
                        <IconButton
                          name="arrow"
                          label="Open matter"
                          onClick={() => onOpenMatter(matter.id)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {canViewBilling && (
                <div>
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] uppercase tracking-[0.16em] text-ink-500">
                      Linked billing
                    </p>
                    <Badge tone="neutral">{selectedInvoices.length}</Badge>
                  </div>
                  {invoicesQuery.isPending ? (
                    <p className="mt-2 text-xs text-ink-500">Loading billing…</p>
                  ) : selectedInvoices.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-500">
                      No invoices issued for this client&apos;s matters yet.
                    </p>
                  ) : (
                    <>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div className="rounded-lg border border-ink-700 bg-ink-950/60 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">
                            Total billed
                          </p>
                          <p className="mt-0.5 text-xs font-semibold tabular-nums text-ink-200">
                            {formatCurrency(
                              selectedInvoices
                                .filter((inv) => inv.status !== 'void')
                                .reduce((sum, inv) => sum + inv.total_cents, 0),
                              selectedInvoices[0]?.currency ?? 'USD',
                            )}
                          </p>
                        </div>
                        <div className="rounded-lg border border-ink-700 bg-ink-950/60 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-[0.14em] text-ink-500">
                            Outstanding
                          </p>
                          <p className="mt-0.5 text-xs font-semibold tabular-nums text-brass-300">
                            {formatCurrency(
                              selectedInvoices
                                .filter((inv) => inv.status === 'draft' || inv.status === 'sent')
                                .reduce(
                                  (sum, inv) => sum + invoiceTotals(inv, inv.payments).remainingCents,
                                  0,
                                ),
                              selectedInvoices[0]?.currency ?? 'USD',
                            )}
                          </p>
                        </div>
                      </div>
                      <ul className="mt-2 divide-y divide-white/5 rounded-lg border border-ink-700">
                        {selectedInvoices.map((invoice) => {
                          const { remainingCents } = invoiceTotals(invoice, invoice.payments);
                          return (
                            <li
                              key={invoice.id}
                              className="flex items-center justify-between gap-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="font-mono text-xs text-ink-200">{invoice.number}</p>
                                <p className="truncate text-[10px] text-ink-500">
                                  {invoice.matters?.matter_number ?? 'Matter'} ·{' '}
                                  {formatDate(invoice.issued_on)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="text-xs tabular-nums text-ink-300">
                                  {remainingCents > 0 && invoice.status !== 'void'
                                    ? `${formatCurrency(remainingCents, invoice.currency)} due`
                                    : formatCurrency(invoice.total_cents, invoice.currency)}
                                </span>
                                <InvoiceStatusBadge status={invoice.status} />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {deleteClient.error && (
                <ErrorNotice message={messageForError(deleteClient.error)} />
              )}
            </div>
          )}
        </Card>

        <ConflictCheckPanel onSelectClient={(clientId) => setSelectedClientId(clientId)} />
      </div>

      <ClientFormModal
        open={formOpen}
        client={editing}
        firmId={firm?.id ?? null}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function Detail({
  icon,
  label,
  value,
}: {
  icon: 'mail' | 'phone' | 'building';
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/60 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-ink-500">
        <Icon name={icon} className="h-3 w-3" />
        {label}
      </div>
      <p className="mt-1 truncate text-xs text-ink-200">{value}</p>
    </div>
  );
}

function ClientFormModal({
  open,
  client,
  firmId,
  onClose,
}: {
  open: boolean;
  client: ClientRow | null;
  firmId: string | null;
  onClose: () => void;
}) {
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ClientKind>('individual');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const addr = (client?.address ?? {}) as Record<string, unknown>;
    setName(client?.name ?? '');
    setKind(client?.kind ?? 'individual');
    setEmail(client?.email ?? '');
    setPhone(client?.phone ?? '');
    setStreet(typeof addr.street === 'string' ? addr.street : '');
    setCity(typeof addr.city === 'string' ? addr.city : '');
    setStateRegion(typeof addr.state === 'string' ? addr.state : '');
    setPostalCode(typeof addr.postal_code === 'string' ? addr.postal_code : '');
    setNotes(client?.notes ?? '');
    setError(null);
  }, [open, client]);

  const pending = createClient.isPending || updateClient.isPending;

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!firmId) {
      setError('No active firm.');
      return;
    }
    if (!name.trim()) {
      setError('Client name is required.');
      return;
    }

    const addressPayload: Record<string, unknown> = {};
    if (street.trim()) addressPayload.street = street.trim();
    if (city.trim()) addressPayload.city = city.trim();
    if (stateRegion.trim()) addressPayload.state = stateRegion.trim();
    if (postalCode.trim()) addressPayload.postal_code = postalCode.trim();

    try {
      if (client) {
        await updateClient.mutateAsync({
          clientId: client.id,
          patch: {
            name: name.trim(),
            kind,
            email: email.trim() || null,
            phone: phone.trim() || null,
            address: addressPayload,
            notes: notes.trim() || null,
          },
        });
      } else {
        await createClient.mutateAsync({
          firmId,
          name: name.trim(),
          kind,
          email: email.trim() || null,
          phone: phone.trim() || null,
          address: addressPayload,
          notes: notes.trim() || null,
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
      title={client ? 'Edit client' : 'New client'}
      description="Contact details are visible to every active member with the clients.read permission."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="client-form" disabled={pending}>
            {pending ? 'Saving…' : client ? 'Save changes' : 'Create client'}
          </Button>
        </>
      }
    >
      <form id="client-form" onSubmit={(event) => void submit(event)} className="space-y-3.5">
        {error && <ErrorNotice message={error} />}
        <Field label="Name" htmlFor="client-name" required>
          <TextInput
            id="client-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Northwind Trading Co."
            required
            maxLength={200}
          />
        </Field>
        <Field label="Type" htmlFor="client-kind">
          <Select
            id="client-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as ClientKind)}
          >
            <option value="individual">Individual</option>
            <option value="company">Company</option>
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email" htmlFor="client-email">
            <TextInput
              id="client-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="billing@client.test"
            />
          </Field>
          <Field label="Phone" htmlFor="client-phone">
            <TextInput
              id="client-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+1 415 555 0100"
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Street address" htmlFor="client-street">
            <TextInput
              id="client-street"
              value={street}
              onChange={(event) => setStreet(event.target.value)}
              placeholder="100 Market St, Suite 400"
            />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="City" htmlFor="client-city">
              <TextInput
                id="client-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder="San Francisco"
              />
            </Field>
            <Field label="State" htmlFor="client-state">
              <TextInput
                id="client-state"
                value={stateRegion}
                onChange={(event) => setStateRegion(event.target.value)}
                placeholder="CA"
              />
            </Field>
            <Field label="Postal" htmlFor="client-postal">
              <TextInput
                id="client-postal"
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value)}
                placeholder="94105"
              />
            </Field>
          </div>
        </div>
        <Field label="Notes" htmlFor="client-notes" hint="Stored as firm-confidential metadata.">
          <Textarea
            id="client-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Engagement notes, billing preferences, related parties…"
          />
        </Field>
      </form>
    </Modal>
  );
}
