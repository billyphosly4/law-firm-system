-- ============================================================================
-- LexFlow schema — invoices, subscriptions, payments, audit logs
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid not null,
  number text not null,
  status public.invoice_status not null default 'draft',
  issued_on date,
  due_on date,
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  notes text,
  stripe_checkout_session_id text unique,
  paid_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  unique (firm_id, number),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete restrict,
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index invoices_firm_status_idx on public.invoices (firm_id, status);
create index invoices_firm_matter_idx on public.invoices (firm_id, matter_id);
create index invoices_matter_idx on public.invoices (matter_id);
create index invoices_created_by_idx on public.invoices (created_by);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  invoice_id uuid not null,
  description text not null check (char_length(btrim(description)) > 0),
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  unit_amount_cents integer not null check (unit_amount_cents >= 0),
  amount_cents integer not null check (amount_cents >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, invoice_id)
    references public.invoices (firm_id, id) on delete cascade
);

create index invoice_items_firm_idx on public.invoice_items (firm_id);
create index invoice_items_invoice_idx on public.invoice_items (firm_id, invoice_id);

-- ---------------------------------------------------------------------------
-- Subscriptions (written by service_role / Stripe webhook)
-- ---------------------------------------------------------------------------

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  status public.subscription_status not null default 'trialing',
  provider text not null default 'stripe',
  provider_subscription_id text,
  seats integer not null default 1 check (seats > 0),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  unique (provider, provider_subscription_id)
);

create index subscriptions_firm_idx on public.subscriptions (firm_id);
create index subscriptions_plan_idx on public.subscriptions (plan_id);
create index subscriptions_status_idx on public.subscriptions (firm_id, status);

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  invoice_id uuid,
  subscription_id uuid,
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  status public.payment_status not null default 'pending',
  provider text not null default 'stripe',
  provider_payment_id text,
  description text,
  paid_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  unique (provider, provider_payment_id),
  check (invoice_id is not null or subscription_id is not null),
  foreign key (firm_id, invoice_id)
    references public.invoices (firm_id, id) on delete restrict,
  foreign key (firm_id, subscription_id)
    references public.subscriptions (firm_id, id) on delete restrict,
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index payments_firm_idx on public.payments (firm_id);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_subscription_idx on public.payments (subscription_id);
create index payments_created_by_idx on public.payments (created_by);

-- ---------------------------------------------------------------------------
-- Audit log (append-only for client roles)
-- ---------------------------------------------------------------------------

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip_address inet,
  created_at timestamptz not null default now()
);

create index audit_logs_firm_created_idx on public.audit_logs (firm_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'invoices', 'invoice_items', 'subscriptions', 'payments'
  ] loop
    execute format(
      'create trigger %I_set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()',
      table_name, table_name
    );
    execute format(
      'create trigger %I_immutable_firm before update on public.%I
         for each row execute function public.prevent_firm_id_change()',
      table_name, table_name
    );
  end loop;

  -- Audit rows are append-only and have no updated_at column.
  execute
    'create trigger audit_logs_immutable_firm before update on public.audit_logs
       for each row execute function public.prevent_firm_id_change()';
end;
$$;
