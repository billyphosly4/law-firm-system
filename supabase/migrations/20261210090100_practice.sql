-- ============================================================================
-- LexFlow schema — clients, matters, documents, tasks, court events
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  kind public.client_kind not null default 'individual',
  email text,
  phone text,
  address jsonb not null default '{}'::jsonb,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index clients_firm_idx on public.clients (firm_id);
create index clients_created_by_idx on public.clients (created_by);
create index clients_firm_name_idx on public.clients (firm_id, lower(name));

-- ---------------------------------------------------------------------------
-- Matters
-- ---------------------------------------------------------------------------

create table public.matters (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  client_id uuid not null,
  matter_number text not null,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  practice_area text,
  status public.matter_status not null default 'open',
  opened_on date not null default current_date,
  closed_on date,
  responsible_user_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  unique (firm_id, matter_number),
  foreign key (firm_id, client_id)
    references public.clients (firm_id, id) on delete restrict,
  foreign key (firm_id, responsible_user_id)
    references public.firm_members (firm_id, user_id)
    on delete set null (responsible_user_id),
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index matters_firm_status_idx on public.matters (firm_id, status);
create index matters_firm_client_idx on public.matters (firm_id, client_id);
create index matters_client_idx on public.matters (client_id);
create index matters_responsible_idx on public.matters (responsible_user_id);
create index matters_created_by_idx on public.matters (created_by);

-- ---------------------------------------------------------------------------
-- Matter membership / per-matter access
-- ---------------------------------------------------------------------------

create table public.matter_members (
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid not null,
  user_id uuid not null,
  access_level public.matter_access not null default 'viewer',
  granted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (matter_id, user_id),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete cascade,
  foreign key (firm_id, user_id)
    references public.firm_members (firm_id, user_id) on delete cascade,
  foreign key (firm_id, granted_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (granted_by)
);

create index matter_members_firm_idx on public.matter_members (firm_id);
create index matter_members_user_idx on public.matter_members (user_id);
create index matter_members_granted_by_idx on public.matter_members (granted_by);

-- Auto-grant the creator lead access to a new matter.
create or replace function public.add_matter_creator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is null then
    return new;
  end if;

  insert into public.matter_members (firm_id, matter_id, user_id, access_level, granted_by)
  values (new.firm_id, new.id, new.created_by, 'lead', new.created_by)
  on conflict (matter_id, user_id) do nothing;

  return new;
end;
$$;

create trigger matters_add_creator
  after insert on public.matters
  for each row execute function public.add_matter_creator();

-- ---------------------------------------------------------------------------
-- Documents (metadata only; bytes live in Supabase Storage)
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid,
  uploaded_by uuid default auth.uid(),
  file_name text not null,
  storage_bucket text not null default 'documents',
  storage_path text not null,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  checksum text,
  visibility public.document_visibility not null default 'matter',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, storage_bucket, storage_path),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete cascade,
  foreign key (firm_id, uploaded_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (uploaded_by)
);

create index documents_firm_idx on public.documents (firm_id);
create index documents_matter_idx on public.documents (firm_id, matter_id);
create index documents_uploaded_by_idx on public.documents (uploaded_by);

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  description text,
  status public.task_status not null default 'todo',
  priority public.task_priority not null default 'normal',
  assigned_to uuid,
  created_by uuid default auth.uid(),
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete cascade,
  foreign key (firm_id, assigned_to)
    references public.firm_members (firm_id, user_id)
    on delete set null (assigned_to),
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index tasks_firm_idx on public.tasks (firm_id);
create index tasks_matter_idx on public.tasks (firm_id, matter_id);
create index tasks_assigned_idx on public.tasks (assigned_to);
create index tasks_created_by_idx on public.tasks (created_by);
create index tasks_firm_status_due_idx on public.tasks (firm_id, status, due_at);

-- ---------------------------------------------------------------------------
-- Court events / deadlines
-- ---------------------------------------------------------------------------

create table public.court_events (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  event_type text not null default 'hearing',
  starts_at timestamptz not null,
  ends_at timestamptz,
  location text,
  judge text,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete cascade,
  foreign key (firm_id, created_by)
    references public.firm_members (firm_id, user_id)
    on delete set null (created_by)
);

create index court_events_firm_idx on public.court_events (firm_id);
create index court_events_matter_idx on public.court_events (firm_id, matter_id);
create index court_events_start_idx on public.court_events (firm_id, starts_at);
create index court_events_created_by_idx on public.court_events (created_by);

-- ---------------------------------------------------------------------------
-- updated_at + immutable firm_id triggers for this migration's tables
-- ---------------------------------------------------------------------------

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'clients', 'matters', 'matter_members',
    'documents', 'tasks', 'court_events'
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
end;
$$;
