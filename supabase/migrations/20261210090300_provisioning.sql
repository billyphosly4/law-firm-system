-- ============================================================================
-- LexFlow schema — provision and protect firm membership
-- ============================================================================

-- When a firm is created from an authenticated request, make its creator the
-- owner immediately. A firm can never exist without an owner through the API.
create or replace function public.add_firm_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_role_id uuid;
begin
  if new.created_by is null then
    return new;
  end if;

  select r.id into owner_role_id from public.roles r where r.key = 'owner';
  if owner_role_id is null then
    raise exception 'System role "owner" is missing';
  end if;

  insert into public.firm_members (firm_id, user_id, role_id, status, joined_at)
  values (new.id, new.created_by, owner_role_id, 'active', now())
  on conflict (firm_id, user_id) do nothing;

  return new;
end;
$$;

create trigger firms_add_owner
  after insert on public.firms
  for each row execute function public.add_firm_owner();

-- ---------------------------------------------------------------------------
-- Auth users -> profile + membership
--
-- Organization and role are read from raw_app_meta_data, which only the
-- service role can write. raw_user_meta_data is user-controlled, so it is
-- used for display fields only. A self-signup can never join an existing firm
-- or choose its own role.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invited_firm uuid;
  invited_role_key text;
  selected_role_id uuid;
  firm_name text;
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''))
  on conflict (id) do nothing;

  invited_firm := nullif(new.raw_app_meta_data ->> 'firm_id', '')::uuid;

  if invited_firm is not null
     and exists (select 1 from public.firms f where f.id = invited_firm) then
    invited_role_key := coalesce(nullif(new.raw_app_meta_data ->> 'role', ''), 'staff');

    select r.id into selected_role_id from public.roles r where r.key = invited_role_key;
    if selected_role_id is null then
      select r.id into selected_role_id from public.roles r where r.key = 'staff';
    end if;
    if selected_role_id is null then
      raise exception 'System role "staff" is missing';
    end if;

    insert into public.firm_members (firm_id, user_id, role_id, status, joined_at)
    values (invited_firm, new.id, selected_role_id, 'active', now())
    on conflict (firm_id, user_id) do nothing;
  else
    firm_name := coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'firm_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'org_name'), ''),
      'My Practice'
    );

    -- firms_add_owner grants the creator the owner role.
    insert into public.firms (name, created_by)
    values (firm_name, new.id);
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- A firm must always retain at least one active owner.
-- Cascading firm deletion is allowed: once the parent firm row is gone the
-- guard steps aside.
-- ---------------------------------------------------------------------------

create or replace function public.protect_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_role_id uuid;
  other_owners integer;
begin
  select r.id into owner_role_id from public.roles r where r.key = 'owner';
  if owner_role_id is null then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not exists (select 1 from public.firms f where f.id = old.firm_id) then
      return old;
    end if;
    if old.role_id = owner_role_id and old.status = 'active' then
      select count(*) into other_owners
      from public.firm_members fm
      where fm.firm_id = old.firm_id
        and fm.role_id = owner_role_id
        and fm.status = 'active'
        and fm.user_id <> old.user_id;

      if other_owners = 0 then
        raise exception 'A firm must retain at least one active owner';
      end if;
    end if;
    return old;
  end if;

  if old.role_id = owner_role_id
     and old.status = 'active'
     and (new.role_id <> owner_role_id or new.status <> 'active') then
    select count(*) into other_owners
    from public.firm_members fm
    where fm.firm_id = old.firm_id
      and fm.role_id = owner_role_id
      and fm.status = 'active'
      and fm.user_id <> old.user_id;

    if other_owners = 0 then
      raise exception 'A firm must retain at least one active owner';
    end if;
  end if;

  return new;
end;
$$;

create trigger firm_members_protect_owners
  before update or delete on public.firm_members
  for each row execute function public.protect_owner_membership();

-- Trigger helpers are never callable directly by clients.
revoke all on function public.add_firm_owner() from public;
revoke all on function public.handle_new_user() from public;
revoke all on function public.protect_owner_membership() from public;
revoke all on function public.add_matter_creator() from public;
revoke all on function public.set_updated_at() from public;
revoke all on function public.prevent_firm_id_change() from public;
