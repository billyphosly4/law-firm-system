-- ============================================================================
-- LexFlow initial schema — core tenancy, identity and catalogs
-- ============================================================================
-- Shared-schema multi-tenancy: every firm-owned row carries firm_id.
-- RLS (see 20261210090200_rls.sql) never trusts a client-supplied firm_id;
-- policies resolve auth.uid() to an active firm_members row through
-- SECURITY DEFINER helpers. Composite foreign keys prevent cross-firm links.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.member_status as enum ('invited', 'active', 'suspended', 'removed');
create type public.client_kind as enum ('individual', 'company');
create type public.matter_status as enum ('open', 'pending', 'closed', 'archived');
create type public.matter_access as enum ('lead', 'editor', 'viewer');
create type public.document_visibility as enum ('private', 'matter', 'firm');
create type public.task_status as enum ('todo', 'in_progress', 'blocked', 'done', 'cancelled');
create type public.task_priority as enum ('low', 'normal', 'high', 'urgent');
create type public.invoice_status as enum ('draft', 'sent', 'paid', 'void');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled', 'incomplete');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded', 'cancelled');

-- ---------------------------------------------------------------------------
-- Global catalogs: roles, permissions, role permissions, plans
-- ---------------------------------------------------------------------------

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_.-]{1,48}$'),
  name text not null,
  level integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.permissions (
  key text primary key check (key ~ '^[a-z][a-z0-9_.-]{1,64}$'),
  description text not null
);

create table public.role_permissions (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission_key text not null references public.permissions (key) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (role_id, permission_key)
);

create index role_permissions_permission_idx on public.role_permissions (permission_key);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  description text,
  price_cents integer not null default 0 check (price_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  features jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- System roles ---------------------------------------------------------------

insert into public.roles (id, key, name, level) values
  ('00000000-0000-4000-8000-000000000001', 'owner',     'Owner',         100),
  ('00000000-0000-4000-8000-000000000002', 'admin',     'Administrator',  80),
  ('00000000-0000-4000-8000-000000000003', 'attorney',  'Attorney',       60),
  ('00000000-0000-4000-8000-000000000004', 'paralegal', 'Paralegal',      40),
  ('00000000-0000-4000-8000-000000000005', 'staff',     'Staff',          20)
on conflict (key) do update set name = excluded.name, level = excluded.level;

insert into public.permissions (key, description) values
  ('firm.manage',             'Update firm profile and settings'),
  ('firm.delete',             'Delete the firm and all tenant data'),
  ('members.read',            'View firm members'),
  ('members.manage',          'Invite, suspend, remove and re-role members'),
  ('clients.read',            'View clients'),
  ('clients.create',          'Create clients'),
  ('clients.update',          'Update clients'),
  ('clients.delete',          'Delete clients'),
  ('matters.read_all',        'View every matter in the firm'),
  ('matters.create',          'Create matters'),
  ('matters.update_all',      'Update every matter in the firm'),
  ('matters.update_assigned', 'Update matters the member is assigned to'),
  ('matters.manage',          'Manage matter membership and access levels'),
  ('matters.delete',          'Delete matters'),
  ('documents.read_all',      'View firm-wide documents'),
  ('documents.upload',        'Upload documents'),
  ('documents.manage',        'Update, move and delete documents'),
  ('tasks.read_all',          'View every task in the firm'),
  ('tasks.create',            'Create tasks'),
  ('tasks.update_assigned',   'Update tasks on accessible matters'),
  ('tasks.manage',            'Manage and delete tasks'),
  ('calendar.read',           'View court events and deadlines'),
  ('calendar.manage',         'Create and manage court events'),
  ('billing.read',            'View all invoices, subscriptions and payments'),
  ('billing.read_assigned',   'View billing for accessible matters'),
  ('billing.manage',          'Create, update and void invoices; manage billing'),
  ('audit.read',              'View the firm audit log'),
  ('audit.write',             'Append audit log entries'),
  ('reports.read',            'View firm reports')
on conflict (key) do update set description = excluded.description;

-- Owner: everything. Admin: everything except deleting the firm.
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
cross join public.permissions p
where r.key = 'owner'
   or (r.key = 'admin' and p.key <> 'firm.delete')
on conflict do nothing;

-- Attorneys work assigned matters; billing is read-only and matter-scoped.
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key in (
  'members.read',
  'clients.read', 'clients.create', 'clients.update',
  'matters.create', 'matters.update_assigned',
  'documents.upload', 'documents.manage',
  'tasks.read_all', 'tasks.create', 'tasks.update_assigned', 'tasks.manage',
  'calendar.read', 'calendar.manage',
  'billing.read_assigned', 'reports.read'
)
where r.key = 'attorney'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key in (
  'members.read',
  'clients.read', 'clients.create', 'clients.update',
  'matters.update_assigned',
  'documents.upload', 'documents.manage',
  'tasks.read_all', 'tasks.create', 'tasks.update_assigned', 'tasks.manage',
  'calendar.read', 'calendar.manage', 'reports.read'
)
where r.key = 'paralegal'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key in (
  'members.read', 'clients.read',
  'documents.upload',
  'tasks.read_all', 'tasks.create',
  'calendar.read'
)
where r.key = 'staff'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.firms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  slug text unique,
  billing_email text,
  settings jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index firms_created_by_idx on public.firms (created_by);

create table public.firm_members (
  firm_id uuid not null references public.firms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete restrict,
  status public.member_status not null default 'active',
  title text,
  invited_by uuid references public.profiles (id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (firm_id, user_id)
);

create index firm_members_user_idx on public.firm_members (user_id);
create index firm_members_role_idx on public.firm_members (role_id);
create index firm_members_status_idx on public.firm_members (firm_id, status);

-- ---------------------------------------------------------------------------
-- Shared trigger functions
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.prevent_firm_id_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.firm_id is distinct from old.firm_id then
    raise exception 'firm_id is immutable';
  end if;
  return new;
end;
$$;

create trigger firms_set_updated_at
  before update on public.firms
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger firm_members_set_updated_at
  before update on public.firm_members
  for each row execute function public.set_updated_at();
create trigger plans_set_updated_at
  before update on public.plans
  for each row execute function public.set_updated_at();
create trigger firm_members_immutable_firm
  before update on public.firm_members
  for each row execute function public.prevent_firm_id_change();
