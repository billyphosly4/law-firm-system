-- ============================================================================
-- LexFlow — subscription lifecycle, payment idempotency and entitlements
-- ============================================================================
-- This migration turns the coarse launch schema into a complete billing
-- lifecycle:
--
--   trial -> active -> past_due/grace_period -> suspended -> cancelled/expired
--
-- Writes to subscriptions and payments are service-role only from here on.
-- Clients may read their firm's billing state but can never activate a plan or
-- insert a successful payment themselves.
--
-- The webhook uses three independent idempotency layers:
--   1. billing_events (provider, provider_event_id) is claimed before work.
--   2. payments (provider, provider_payment_id) and (provider, idempotency_key)
--      make a replayed payment a no-op.
--   3. subscriptions are upserted by (provider, provider_subscription_id) from
--      provider-authoritative periods, so applying the same event twice is
--      harmless.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Subscription status enum
-- ---------------------------------------------------------------------------
-- `trialing` becomes `trial`, `canceled` becomes `cancelled`, and the dunning
-- `incomplete` state is folded into `past_due`. `grace_period`, `suspended`
-- and `expired` are new.

alter table public.subscriptions alter column status drop default;

create type public.subscription_state as enum (
  'trial',
  'active',
  'past_due',
  'grace_period',
  'suspended',
  'cancelled',
  'expired'
);

alter table public.subscriptions
  alter column status type public.subscription_state
  using (
    case status::text
      when 'trialing' then 'trial'
      when 'canceled' then 'cancelled'
      when 'incomplete' then 'past_due'
      else status::text
    end
  )::public.subscription_state;

alter table public.subscriptions alter column status set default 'trial';

-- ---------------------------------------------------------------------------
-- 2. Plan provider mapping and limits
-- ---------------------------------------------------------------------------

alter table public.plans
  add column provider_price_id text,
  add column trial_days integer not null default 0
    check (trial_days between 0 and 365),
  add column max_seats integer check (max_seats > 0),
  add column storage_limit_bytes bigint check (storage_limit_bytes >= 0);

create unique index plans_provider_price_uidx
  on public.plans (provider_price_id)
  where provider_price_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Subscription lifecycle columns
-- ---------------------------------------------------------------------------

alter table public.subscriptions
  add column trial_ends_at timestamptz,
  add column grace_ends_at timestamptz,
  add column suspended_at timestamptz,
  add column cancelled_at timestamptz,
  add column ended_at timestamptz,
  add column provider_customer_id text,
  add column status_reason text,
  add column last_provider_event_at timestamptz,
  add column metadata jsonb not null default '{}'::jsonb;

alter table public.subscriptions
  add constraint subscriptions_period_order_check
  check (
    current_period_start is null
    or current_period_end is null
    or current_period_end > current_period_start
  );

create index subscriptions_provider_customer_idx
  on public.subscriptions (firm_id, provider_customer_id);
create index subscriptions_period_end_idx
  on public.subscriptions (status, current_period_end);

-- ---------------------------------------------------------------------------
-- 4. Payment idempotency and reconciliation columns
-- ---------------------------------------------------------------------------

alter table public.payments
  add column provider_event_id text,
  add column idempotency_key text,
  add column provider_invoice_id text,
  add column failure_code text,
  add column refunded_amount_cents integer not null default 0
    check (
      refunded_amount_cents >= 0
      and refunded_amount_cents <= amount_cents
    ),
  add column metadata jsonb not null default '{}'::jsonb;

create unique index payments_provider_event_uidx
  on public.payments (provider, provider_event_id)
  where provider_event_id is not null;

create unique index payments_idempotency_uidx
  on public.payments (provider, idempotency_key)
  where idempotency_key is not null;

create index payments_provider_invoice_idx
  on public.payments (provider, provider_invoice_id)
  where provider_invoice_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Webhook event ledger
-- ---------------------------------------------------------------------------
-- Every provider event is claimed exactly once. A failed event can be
-- reclaimed after a five minute lease; a processed event can never run again.

create table public.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'stripe',
  provider_event_id text not null,
  event_type text not null,
  firm_id uuid references public.firms (id) on delete set null,
  payload_hash text not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'ignored', 'failed')),
  attempts integer not null default 1 check (attempts > 0),
  error_code text,
  locked_at timestamptz,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);

create index billing_events_firm_received_idx
  on public.billing_events (firm_id, received_at desc);
create index billing_events_status_locked_idx
  on public.billing_events (status, locked_at);

-- ---------------------------------------------------------------------------
-- 6. Checkout attempt ledger (payment initiation idempotency)
-- ---------------------------------------------------------------------------
-- A client retry with the same idempotency key reuses the same Stripe session
-- instead of opening a second subscription checkout.

create table public.billing_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references public.firms (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  created_by uuid references public.profiles (id) on delete set null,
  idempotency_key text not null
    check (char_length(btrim(idempotency_key)) between 1 and 200),
  provider text not null default 'stripe',
  provider_session_id text,
  provider_subscription_id text,
  seats integer not null default 1 check (seats > 0),
  status text not null default 'open'
    check (status in ('open', 'completed', 'expired', 'failed')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (firm_id, idempotency_key),
  unique (provider, provider_session_id)
);

create index billing_checkout_sessions_firm_idx
  on public.billing_checkout_sessions (firm_id, created_at desc);
create index billing_checkout_sessions_subscription_idx
  on public.billing_checkout_sessions (provider, provider_subscription_id);

create trigger billing_checkout_sessions_set_updated_at
  before update on public.billing_checkout_sessions
  for each row execute function public.set_updated_at();

create trigger billing_checkout_sessions_immutable_firm
  before update on public.billing_checkout_sessions
  for each row execute function public.prevent_firm_id_change();

-- ---------------------------------------------------------------------------
-- 7. Entitlement helpers
-- ---------------------------------------------------------------------------

-- Reads a non-negative integer out of a jsonb features blob without raising on
-- malformed data (a bad plan row must not break every policy evaluation).
create or replace function public.jsonb_positive_int(p jsonb, key text)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p is not null and (p ->> key) ~ '^[0-9]{1,18}$'
    then (p ->> key)::bigint
  end;
$$;

-- The single source of truth for "does this status grant access right now?".
-- past_due means Stripe is still retrying but access has lapsed; grace_period
-- is the explicit, time-boxed window the product shows to the customer.
create or replace function public.subscription_grants_access(
  p_status public.subscription_state,
  p_trial_ends_at timestamptz,
  p_current_period_end timestamptz,
  p_grace_ends_at timestamptz
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_status
    when 'trial' then
      coalesce(p_trial_ends_at, p_current_period_end) is null
      or coalesce(p_trial_ends_at, p_current_period_end) > now()
    when 'active' then
      p_current_period_end is null or p_current_period_end > now()
    when 'grace_period' then
      p_grace_ends_at is not null and p_grace_ends_at > now()
    else false
  end;
$$;

-- Feature gate used by RLS, storage policies and Edge Functions.
-- The plan must be active and its `features` object must contain
-- {"<feature>": true}. A lapsed status denies access even when the feature is
-- present on the plan.
create or replace function public.firm_has_feature(target_firm_id uuid, target_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscriptions s
    join public.plans p on p.id = s.plan_id
    where s.firm_id = target_firm_id
      and p.active
      and public.subscription_grants_access(
        s.status,
        s.trial_ends_at,
        s.current_period_end,
        s.grace_ends_at
      )
      and p.features @> jsonb_build_object(target_feature, true)
  );
$$;

-- Backwards-compatible name used by the storage policies.
create or replace function public.firm_has_document_entitlement(target_firm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.firm_has_feature(target_firm_id, 'documents');
$$;

-- The old enum is now unreferenced by the column. Drop it so no stale status
-- values can leak into new code.
drop type public.subscription_status;

-- Snapshot used by Edge Functions and the billing screen. Service role only:
-- it includes usage counts across the firm.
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
      p.storage_limit_bytes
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
      ) as documents
  )
  select jsonb_build_object(
    'firmId', target_firm_id,
    'subscriptionId', r.id,
    'planKey', r.plan_key,
    'planName', r.plan_name,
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
      )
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
      'documents', u.documents
    )
  )
  from usage u
  left join ranked r on true;
$$;

-- Server-side capacity check. `delta` is the additional usage being requested;
-- negative values are treated as zero so a caller cannot "free up" capacity.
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
    else false
  end
  from snapshot;
$$;

-- ---------------------------------------------------------------------------
-- 8. Webhook event claim / finish helpers (service_role only)
-- ---------------------------------------------------------------------------

create or replace function public.billing_claim_event(
  p_provider text,
  p_event_id text,
  p_event_type text,
  p_payload_hash text,
  p_firm_id uuid
)
returns table (event_row_id uuid, should_process boolean, state text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
  v_locked_at timestamptz;
begin
  insert into public.billing_events (
    provider,
    provider_event_id,
    event_type,
    payload_hash,
    firm_id,
    status,
    locked_at,
    attempts
  ) values (
    p_provider,
    p_event_id,
    p_event_type,
    p_payload_hash,
    p_firm_id,
    'processing',
    now(),
    1
  )
  on conflict (provider, provider_event_id) do nothing
  returning id into v_id;

  if v_id is not null then
    return query select v_id, true, 'processing'::text;
    return;
  end if;

  select be.id, be.status, be.locked_at
    into v_id, v_status, v_locked_at
  from public.billing_events be
  where be.provider = p_provider
    and be.provider_event_id = p_event_id
  for update;

  if v_status in ('processed', 'ignored') then
    return query select v_id, false, v_status;
  elsif v_status = 'processing'
        and v_locked_at is not null
        and v_locked_at > now() - interval '5 minutes' then
    -- Another worker holds an unexpired lease.
    return query select v_id, false, 'processing'::text;
  else
    update public.billing_events
       set status = 'processing',
           attempts = attempts + 1,
           locked_at = now(),
           error_code = null
     where id = v_id;
    return query select v_id, true, 'processing'::text;
  end if;
end;
$$;

create or replace function public.billing_finish_event(
  p_event_row_id uuid,
  p_status text,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('processed', 'ignored', 'failed') then
    raise exception 'invalid billing event status: %', p_status
      using errcode = '22023';
  end if;

  update public.billing_events
     set status = p_status,
         error_code = p_error_code,
         processed_at = case
           when p_status in ('processed', 'ignored') then now()
           else processed_at
         end,
         locked_at = null
   where id = p_event_row_id
     and status = 'processing';
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Privileges and RLS
-- ---------------------------------------------------------------------------
-- Clients keep read access to their firm's billing state but lose every write
-- path. Plan activation and payment settlement are server-only.

alter table public.billing_events enable row level security;
alter table public.billing_checkout_sessions enable row level security;

drop policy if exists subscriptions_insert on public.subscriptions;
drop policy if exists subscriptions_update on public.subscriptions;
drop policy if exists subscriptions_delete on public.subscriptions;
drop policy if exists payments_insert on public.payments;
drop policy if exists payments_update on public.payments;
drop policy if exists payments_delete on public.payments;

revoke insert, update, delete
  on public.subscriptions, public.payments
  from authenticated;

revoke all on public.billing_events from anon, authenticated;
revoke all on public.billing_checkout_sessions from anon, authenticated;

grant all on public.billing_events to service_role;
grant all on public.billing_checkout_sessions to service_role;
grant all on public.subscriptions to service_role;
grant all on public.payments to service_role;
grant select on public.plans to service_role;
grant select on public.firms to service_role;
grant select on public.profiles to service_role;
grant select on public.documents to service_role;
grant select on public.firm_members to service_role;

revoke all on function public.jsonb_positive_int(jsonb, text) from public;
revoke all on function public.subscription_grants_access(
  public.subscription_state, timestamptz, timestamptz, timestamptz
) from public;
revoke all on function public.firm_has_feature(uuid, text) from public;
revoke all on function public.firm_has_document_entitlement(uuid) from public;
revoke all on function public.firm_entitlements(uuid) from public;
revoke all on function public.firm_within_usage_limit(uuid, text, bigint) from public;
revoke all on function public.billing_claim_event(text, text, text, text, uuid) from public;
revoke all on function public.billing_finish_event(uuid, text, text) from public;

grant execute on function public.subscription_grants_access(
  public.subscription_state, timestamptz, timestamptz, timestamptz
) to service_role;
grant execute on function public.firm_has_feature(uuid, text)
  to authenticated, service_role;
grant execute on function public.firm_has_document_entitlement(uuid)
  to authenticated, service_role;
grant execute on function public.firm_entitlements(uuid) to service_role;
grant execute on function public.firm_within_usage_limit(uuid, text, bigint)
  to authenticated, service_role;
grant execute on function public.billing_claim_event(text, text, text, text, uuid)
  to service_role;
grant execute on function public.billing_finish_event(uuid, text, text)
  to service_role;

