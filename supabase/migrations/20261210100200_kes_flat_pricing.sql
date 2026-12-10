-- ============================================================================
-- LexFlow — KES flat per-firm pricing, plan catalog, and matter entitlements
-- ============================================================================
-- Aligns the billing catalog to flat per-firm Kenyan Shilling pricing with
-- monthly/yearly intervals. Amounts are stored as integer subunits in
-- `price_cents` (KES has 100 cents per shilling) so existing money columns
-- remain consistent.
--
-- This migration is additive: it seeds/updates plan rows, extends the
-- entitlement snapshot with a matter limit, and provisions a 14-day trial
-- subscription for firms that have no subscription.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Plan catalog (idempotent upsert by key)
-- ---------------------------------------------------------------------------

insert into public.plans (
  key, name, description, price_cents, currency, billing_interval,
  trial_days, max_seats, storage_limit_bytes, active, features
) values
  (
    'trial',
    'Trial',
    '14-day trial for a new firm.',
    0,
    'KES',
    'month',
    14,
    3,
    2147483648, -- 2 GB
    true,
    jsonb_build_object(
      'documents', true,
      'max_matters', 15
    )
  ),
  (
    'starter_monthly',
    'Starter',
    'For small practices getting started.',
    300000, -- KES 3,000.00
    'KES',
    'month',
    0,
    3,
    10737418240, -- 10 GB
    true,
    jsonb_build_object(
      'documents', true
    )
  ),
  (
    'starter_yearly',
    'Starter',
    'For small practices getting started. Billed yearly (2 months free).',
    3000000, -- KES 30,000.00
    'KES',
    'year',
    0,
    3,
    10737418240, -- 10 GB
    true,
    jsonb_build_object(
      'documents', true
    )
  ),
  (
    'practice_monthly',
    'Practice',
    'For growing firms that need collaboration and billing.',
    850000, -- KES 8,500.00
    'KES',
    'month',
    0,
    15,
    107374182400, -- 100 GB
    true,
    jsonb_build_object(
      'documents', true,
      'conflict_checks', true,
      'billing', true
    )
  ),
  (
    'practice_yearly',
    'Practice',
    'For growing firms that need collaboration and billing. Billed yearly (2 months free).',
    8500000, -- KES 85,000.00
    'KES',
    'year',
    0,
    15,
    107374182400, -- 100 GB
    true,
    jsonb_build_object(
      'documents', true,
      'conflict_checks', true,
      'billing', true
    )
  ),
  (
    'chambers_monthly',
    'Chambers',
    'For established chambers that need full control and scale.',
    1800000, -- KES 18,000.00
    'KES',
    'month',
    0,
    null, -- unlimited seats
    536870912000, -- 500 GB
    true,
    jsonb_build_object(
      'documents', true,
      'conflict_checks', true,
      'billing', true,
      'custom_roles', true,
      'audit_logs', true
    )
  ),
  (
    'chambers_yearly',
    'Chambers',
    'For established chambers that need full control and scale. Billed yearly (2 months free).',
    18000000, -- KES 180,000.00
    'KES',
    'year',
    0,
    null, -- unlimited seats
    536870912000, -- 500 GB
    true,
    jsonb_build_object(
      'documents', true,
      'conflict_checks', true,
      'billing', true,
      'custom_roles', true,
      'audit_logs', true
    )
  )
on conflict (key) do update set
  name = excluded.name,
  description = excluded.description,
  price_cents = excluded.price_cents,
  currency = excluded.currency,
  billing_interval = excluded.billing_interval,
  trial_days = excluded.trial_days,
  max_seats = excluded.max_seats,
  storage_limit_bytes = excluded.storage_limit_bytes,
  active = excluded.active,
  features = excluded.features,
  updated_at = now();

-- ---------------------------------------------------------------------------
-- 2. Extend entitlement snapshot with matter usage/limit
-- ---------------------------------------------------------------------------
-- Adds `usage.matters` and `limits.matters` (null means unlimited). Also adds
-- the plan currency/price/interval so the UI can render the live plan without
-- guessing.

create or replace function public.firm_entitlements(target_firm_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ranked as (
    select
      s.*,
      p.key as plan_key,
      p.name as plan_name,
      p.features,
      p.active as plan_active,
      p.max_seats,
      p.storage_limit_bytes,
      p.currency as plan_currency,
      p.price_cents as plan_price_cents,
      p.billing_interval as plan_billing_interval
    from public.subscriptions s
    join public.plans p on p.id = s.plan_id
    where s.firm_id = target_firm_id
    order by
      case s.status
        when 'active' then 0
        when 'trial' then 1
        when 'grace_period' then 2
        when 'past_due' then 3
        else 4
      end,
      s.created_at desc
    limit 1
  ),
  usage as (
    select
      (
        select count(*)
        from public.firm_members fm
        where fm.firm_id = target_firm_id
          and fm.status in ('active', 'invited')
      ) as members,
      (
        select coalesce(sum(d.size_bytes), 0)
        from public.documents d
        where d.firm_id = target_firm_id
      ) as storage_bytes,
      (
        select count(*)
        from public.documents d
        where d.firm_id = target_firm_id
      ) as documents,
      (
        select count(*)
        from public.matters m
        where m.firm_id = target_firm_id
          and m.status <> 'archived'
      ) as matters
  )
  select jsonb_build_object(
    'firmId', target_firm_id,
    'subscriptionId', r.id,
    'planKey', r.plan_key,
    'planName', r.plan_name,
    'planCurrency', r.plan_currency,
    'planPriceCents', r.plan_price_cents,
    'planInterval', r.plan_billing_interval,
    'status', coalesce(r.status::text, 'none'),
    'entitled', coalesce(
      r.plan_active
      and public.subscription_grants_access(
        r.status,
        r.trial_ends_at,
        r.current_period_end,
        r.grace_ends_at
      ),
      false
    ),
    'features', coalesce(r.features, '{}'::jsonb),
    'limits', jsonb_build_object(
      'seats', case
        when r.id is null then null
        else least(
          r.seats,
          coalesce(
            r.max_seats,
            public.jsonb_positive_int(r.features, 'seats'),
            r.seats
          )
        )
      end,
      'storageBytes', coalesce(
        r.storage_limit_bytes,
        public.jsonb_positive_int(r.features, 'storage_bytes'),
        public.jsonb_positive_int(r.features, 'storage_mb') * 1048576
      ),
      'matters', public.jsonb_positive_int(r.features, 'max_matters')
    ),
    'period', jsonb_build_object(
      'start', r.current_period_start,
      'end', r.current_period_end
    ),
    'trialEndsAt', r.trial_ends_at,
    'graceEndsAt', r.grace_ends_at,
    'usage', jsonb_build_object(
      'members', u.members,
      'storageBytes', u.storage_bytes,
      'documents', u.documents,
      'matters', u.matters
    )
  )
  from usage u
  left join ranked r on true;
$$;

-- Extend capacity check to support the 'matters' metric (active, non-archived).
create or replace function public.firm_within_usage_limit(
  target_firm_id uuid,
  target_metric text,
  delta bigint default 0
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with snapshot as (
    select public.firm_entitlements(target_firm_id) as e
  )
  select case
    when not coalesce((e ->> 'entitled')::boolean, false) then false
    when target_metric in ('members', 'seats') then
      (e #>> '{limits,seats}') is null
      or (e #>> '{usage,members}')::bigint + greatest(delta, 0)
        <= (e #>> '{limits,seats}')::bigint
    when target_metric in ('storage', 'storage_bytes') then
      (e #>> '{limits,storageBytes}') is null
      or (e #>> '{usage,storageBytes}')::bigint + greatest(delta, 0)
        <= (e #>> '{limits,storageBytes}')::bigint
    when target_metric = 'matters' then
      (e #>> '{limits,matters}') is null
      or (e #>> '{usage,matters}')::bigint + greatest(delta, 0)
        <= (e #>> '{limits,matters}')::bigint
    else false
  end
  from snapshot;
$$;

-- ---------------------------------------------------------------------------
-- 3. Provision a 14-day trial subscription for new firms
-- ---------------------------------------------------------------------------

create or replace function public.provision_firm_trial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trial_plan_id uuid;
  trial_days integer;
begin
  select p.id, p.trial_days
    into trial_plan_id, trial_days
  from public.plans p
  where p.key = 'trial' and p.active = true
  limit 1;

  if trial_plan_id is null then
    -- No trial plan seeded yet; do not block firm creation.
    return new;
  end if;

  insert into public.subscriptions (
    firm_id,
    plan_id,
    status,
    seats,
    current_period_start,
    current_period_end,
    trial_ends_at,
    status_reason
  ) values (
    new.id,
    trial_plan_id,
    'trial',
    1,
    now(),
    now() + make_interval(days => greatest(coalesce(trial_days, 14), 1)),
    now() + make_interval(days => greatest(coalesce(trial_days, 14), 1)),
    'firm_created_trial'
  )
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists firms_provision_trial on public.firms;
create trigger firms_provision_trial
  after insert on public.firms
  for each row execute function public.provision_firm_trial();

revoke all on function public.provision_firm_trial() from public;

-- Backfill: firms with no subscription get the trial (starting now).
insert into public.subscriptions (
  firm_id,
  plan_id,
  status,
  seats,
  current_period_start,
  current_period_end,
  trial_ends_at,
  status_reason
)
select
  f.id,
  p.id,
  'trial',
  1,
  now(),
  now() + make_interval(days => greatest(coalesce(p.trial_days, 14), 1)),
  now() + make_interval(days => greatest(coalesce(p.trial_days, 14), 1)),
  'backfill_trial'
from public.firms f
join public.plans p on p.key = 'trial' and p.active = true
where not exists (
  select 1 from public.subscriptions s where s.firm_id = f.id
);
