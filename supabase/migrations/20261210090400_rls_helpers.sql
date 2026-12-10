-- ============================================================================
-- LexFlow RLS — helper functions, grants, RLS enablement
-- ============================================================================
-- Every helper is SECURITY DEFINER with an empty search_path so policy
-- subqueries do not recurse through RLS and cannot be hijacked by schema
-- shadowing. Execute is granted to authenticated only.
-- ============================================================================

create or replace function public.is_firm_member(target_firm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.firm_members fm
    where fm.firm_id = target_firm_id
      and fm.user_id = auth.uid()
      and fm.status = 'active'
  );
$$;

create or replace function public.has_firm_role(target_firm_id uuid, target_role_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.firm_members fm
    join public.roles r on r.id = fm.role_id
    where fm.firm_id = target_firm_id
      and fm.user_id = auth.uid()
      and fm.status = 'active'
      and r.key = target_role_key
  );
$$;

create or replace function public.is_firm_owner(target_firm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_firm_role(target_firm_id, 'owner');
$$;

create or replace function public.has_firm_permission(target_firm_id uuid, target_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.firm_members fm
    join public.role_permissions rp on rp.role_id = fm.role_id
    where fm.firm_id = target_firm_id
      and fm.user_id = auth.uid()
      and fm.status = 'active'
      and rp.permission_key = target_permission
  );
$$;

create or replace function public.is_owner_role(target_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.roles r
    where r.id = target_role_id
      and r.key = 'owner'
  );
$$;

create or replace function public.can_access_matter(target_firm_id uuid, target_matter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_firm_member(target_firm_id)
    -- The matter must belong to the same firm. Without this, a caller holding
    -- matters.read_all in firm A could pass firm A with a matter id from firm B.
    and exists (
      select 1
      from public.matters m
      where m.id = target_matter_id
        and m.firm_id = target_firm_id
    )
    and (
      public.has_firm_permission(target_firm_id, 'matters.read_all')
      or exists (
        select 1
        from public.matter_members mm
        where mm.firm_id = target_firm_id
          and mm.matter_id = target_matter_id
          and mm.user_id = auth.uid()
      )
    );
$$;

create or replace function public.is_matter_lead(target_firm_id uuid, target_matter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matter_members mm
    where mm.firm_id = target_firm_id
      and mm.matter_id = target_matter_id
      and mm.user_id = auth.uid()
      and mm.access_level = 'lead'
  );
$$;

create or replace function public.shares_firm_with(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.firm_members mine
    join public.firm_members theirs on theirs.firm_id = mine.firm_id
    where mine.user_id = auth.uid()
      and mine.status = 'active'
      and theirs.user_id = target_user_id
      and theirs.status = 'active'
  );
$$;

create or replace function public.can_read_invoice(target_firm_id uuid, target_invoice_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.invoices i
    where i.id = target_invoice_id
      and i.firm_id = target_firm_id
      and (
        public.has_firm_permission(target_firm_id, 'billing.read')
        or (
          public.has_firm_permission(target_firm_id, 'billing.read_assigned')
          and public.can_access_matter(target_firm_id, i.matter_id)
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------

revoke all on function public.is_firm_member(uuid) from public;
revoke all on function public.has_firm_role(uuid, text) from public;
revoke all on function public.is_firm_owner(uuid) from public;
revoke all on function public.has_firm_permission(uuid, text) from public;
revoke all on function public.is_owner_role(uuid) from public;
revoke all on function public.can_access_matter(uuid, uuid) from public;
revoke all on function public.is_matter_lead(uuid, uuid) from public;
revoke all on function public.shares_firm_with(uuid) from public;
revoke all on function public.can_read_invoice(uuid, uuid) from public;

grant execute on function public.is_firm_member(uuid) to authenticated;
grant execute on function public.has_firm_role(uuid, text) to authenticated;
grant execute on function public.is_firm_owner(uuid) to authenticated;
grant execute on function public.has_firm_permission(uuid, text) to authenticated;
grant execute on function public.is_owner_role(uuid) to authenticated;
grant execute on function public.can_access_matter(uuid, uuid) to authenticated;
grant execute on function public.is_matter_lead(uuid, uuid) to authenticated;
grant execute on function public.shares_firm_with(uuid) to authenticated;
grant execute on function public.can_read_invoice(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS on every table (reference catalogs included; they are read-only)
-- ---------------------------------------------------------------------------

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'roles', 'permissions', 'role_permissions', 'plans',
    'profiles', 'firms', 'firm_members',
    'clients', 'matters', 'matter_members',
    'documents', 'tasks', 'court_events',
    'invoices', 'invoice_items', 'subscriptions', 'payments',
    'audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table grants. Policies still decide which rows and actions are allowed.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

grant select on public.roles, public.permissions, public.role_permissions, public.plans
  to authenticated;
grant select, insert, update, delete on
  public.firms, public.profiles, public.firm_members,
  public.clients, public.matters, public.matter_members,
  public.documents, public.tasks, public.court_events,
  public.invoices, public.invoice_items, public.subscriptions, public.payments
  to authenticated;

-- Audit rows are append-only for client roles.
grant select, insert on public.audit_logs to authenticated;
