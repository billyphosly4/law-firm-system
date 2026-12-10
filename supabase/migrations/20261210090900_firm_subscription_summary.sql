-- ============================================================================
-- LexFlow — membership-scoped subscription summary for the renderer
-- ============================================================================
-- `firm_entitlements()` is deliberately service-role only because it exposes
-- usage counts. Members still need to render the subscription banner and decide
-- whether paid UI actions are available, so this wrapper exposes the same
-- snapshot only to active members of the target firm.
-- ============================================================================

create or replace function public.firm_subscription_summary(target_firm_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_firm_member(target_firm_id) then
    raise exception 'You are not an active member of this firm'
      using errcode = '42501';
  end if;

  return public.firm_entitlements(target_firm_id);
end;
$$;

revoke all on function public.firm_subscription_summary(uuid) from public;
grant execute on function public.firm_subscription_summary(uuid)
  to authenticated, service_role;
