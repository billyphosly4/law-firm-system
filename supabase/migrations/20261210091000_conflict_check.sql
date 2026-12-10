-- ============================================================================
-- LexFlow — conflict-check search
-- ============================================================================
-- A conflict check must search the *whole* firm, not only the matters the
-- caller can open. This SECURITY DEFINER function therefore bypasses row
-- policies but gates the call on active membership plus `clients.read`, and
-- returns only the minimum identifying fields needed by the UI.
-- ============================================================================

create or replace function public.conflict_check(target_firm_id uuid, needle text)
returns table (
  client_id uuid,
  client_name text,
  client_kind public.client_kind,
  matter_id uuid,
  matter_number text,
  matter_title text,
  matter_status public.matter_status
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_needle text := btrim(coalesce(needle, ''));
begin
  if not public.is_firm_member(target_firm_id) then
    raise exception 'You are not an active member of this firm'
      using errcode = '42501';
  end if;

  if not public.has_firm_permission(target_firm_id, 'clients.read') then
    raise exception 'You do not have permission to run conflict checks'
      using errcode = '42501';
  end if;

  if char_length(v_needle) < 2 then
    return;
  end if;

  return query
    select
      c.id,
      c.name,
      c.kind,
      m.id,
      m.matter_number,
      m.title,
      m.status
    from public.clients c
    left join public.matters m
      on m.firm_id = c.firm_id
     and m.client_id = c.id
    where c.firm_id = target_firm_id
      and (
        c.name ilike '%' || v_needle || '%'
        or c.email ilike '%' || v_needle || '%'
        or m.title ilike '%' || v_needle || '%'
        or m.matter_number ilike '%' || v_needle || '%'
      )
    order by c.name asc, m.matter_number asc
    limit 25;
end;
$$;

revoke all on function public.conflict_check(uuid, text) from public;
grant execute on function public.conflict_check(uuid, text) to authenticated, service_role;
