-- Backfill profiles for accounts created before profile provisioning was reliable.
insert into public.profiles (id, full_name)
select
  u.id,
  nullif(btrim(u.raw_user_meta_data ->> 'full_name'), '')
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- Ensure older authenticated accounts have a profile before creating a firm.
create or replace function public.create_firm(p_name text)
returns public.firms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_name text;
  v_firm public.firms;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required'
      using errcode = '42501';
  end if;

  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    raise exception 'Firm name must be between 1 and 200 characters'
      using errcode = '22023';
  end if;

  insert into public.profiles (id)
  values (v_uid)
  on conflict (id) do nothing;

  insert into public.firms (name, created_by)
  values (v_name, v_uid)
  returning * into v_firm;

  insert into public.firm_members (firm_id, user_id, role_id, status, joined_at)
  select v_firm.id, v_uid, r.id, 'active'::public.member_status, now()
  from public.roles r
  where r.key = 'owner'
  on conflict (firm_id, user_id) do nothing;

  if not exists (
    select 1
    from public.firm_members fm
    join public.roles r on r.id = fm.role_id
    where fm.firm_id = v_firm.id
      and fm.user_id = v_uid
      and r.key = 'owner'
      and fm.status = 'active'
  ) then
    raise exception 'Could not provision firm ownership'
      using errcode = 'P0001';
  end if;

  return v_firm;
end;
$$;

comment on function public.create_firm(text) is
  'Creates a firm owned by auth.uid() and ensures an active owner membership.';

revoke all on function public.create_firm(text) from public;
grant execute on function public.create_firm(text) to authenticated;
