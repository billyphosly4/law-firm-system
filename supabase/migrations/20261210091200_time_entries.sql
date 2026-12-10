-- ============================================================================
-- LexFlow — time capture
-- ============================================================================
-- Time entries belong to a firm, a matter and the member who performed the
-- work. Attribution is always the authenticated user; RLS rejects any row that
-- claims another user, and matter access is re-checked on every write.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Permissions
-- ---------------------------------------------------------------------------

insert into public.permissions (key, description) values
  ('time.read',   'View time entries'),
  ('time.create', 'Log time entries'),
  ('time.manage', 'Edit and delete time entries across the firm')
on conflict (key) do update set description = excluded.description;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key in ('time.read', 'time.create', 'time.manage')
where r.key in ('owner', 'admin', 'attorney')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
join public.permissions p on p.key in ('time.read', 'time.create')
where r.key in ('paralegal', 'staff')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Time entries
-- ---------------------------------------------------------------------------

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  matter_id uuid not null,
  user_id uuid not null,
  entry_date date not null default current_date,
  minutes integer not null check (minutes > 0 and minutes <= 1440),
  billable boolean not null default true,
  rate_cents integer not null default 0 check (rate_cents >= 0),
  narrative text not null check (char_length(btrim(narrative)) between 1 and 2000),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'billed', 'written_off')),
  invoice_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, id),
  foreign key (firm_id, matter_id)
    references public.matters (firm_id, id) on delete cascade,
  foreign key (firm_id, user_id)
    references public.firm_members (firm_id, user_id) on delete restrict,
  foreign key (firm_id, invoice_id)
    references public.invoices (firm_id, id) on delete set null (invoice_id)
);

create index time_entries_firm_date_idx
  on public.time_entries (firm_id, entry_date desc);
create index time_entries_firm_matter_idx
  on public.time_entries (firm_id, matter_id);
create index time_entries_firm_user_idx
  on public.time_entries (firm_id, user_id);
create index time_entries_firm_status_idx
  on public.time_entries (firm_id, status);
create index time_entries_invoice_idx
  on public.time_entries (invoice_id)
  where invoice_id is not null;

create trigger time_entries_set_updated_at
  before update on public.time_entries
  for each row execute function public.set_updated_at();

create trigger time_entries_immutable_firm
  before update on public.time_entries
  for each row execute function public.prevent_firm_id_change();

-- ---------------------------------------------------------------------------
-- 3. RLS and grants
-- ---------------------------------------------------------------------------

alter table public.time_entries enable row level security;

create policy time_entries_select on public.time_entries
  for select to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'time.read')
    and (
      user_id = auth.uid()
      or public.can_access_matter(firm_id, matter_id)
    )
  );

create policy time_entries_insert on public.time_entries
  for insert to authenticated
  with check (
    public.is_firm_member(firm_id)
    and public.has_firm_permission(firm_id, 'time.create')
    and user_id = auth.uid()
    and public.can_access_matter(firm_id, matter_id)
  );

create policy time_entries_update on public.time_entries
  for update to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.can_access_matter(firm_id, matter_id)
    and (
      (user_id = auth.uid() and status = 'draft')
      or public.has_firm_permission(firm_id, 'time.manage')
    )
  )
  with check (
    public.is_firm_member(firm_id)
    and public.can_access_matter(firm_id, matter_id)
    and (
      user_id = auth.uid()
      or public.has_firm_permission(firm_id, 'time.manage')
    )
  );

create policy time_entries_delete on public.time_entries
  for delete to authenticated
  using (
    public.is_firm_member(firm_id)
    and public.can_access_matter(firm_id, matter_id)
    and (
      (user_id = auth.uid() and status = 'draft')
      or public.has_firm_permission(firm_id, 'time.manage')
    )
  );

revoke all on public.time_entries from anon;
grant select, insert, update, delete on public.time_entries to authenticated;
