-- LexFlow RLS tests (pgTAP)
-- Run with: supabase test db
--
-- Covered:
--   * firm isolation by active membership
--   * matter-level access for assigned-only roles
--   * invoice visibility scoped to accessible matters
--   * write denial without a billing permission
--   * composite foreign keys rejecting cross-firm links

begin;

set search_path = public, extensions;
create extension if not exists pgtap with schema extensions;

select plan(9);

-- ---------------------------------------------------------------------------
-- Fixtures (inserted as postgres, bypassing RLS)
-- ---------------------------------------------------------------------------

insert into public.firms (id, name, slug) values
  ('10000000-0000-4000-8000-000000000001', 'Alpha LLP', 'alpha-test'),
  ('10000000-0000-4000-8000-000000000002', 'Beta LLP', 'beta-test')
on conflict (id) do nothing;

insert into auth.users (
  id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'owner-a@test.lexflow', now(),
   '{"firm_id":"10000000-0000-4000-8000-000000000001","role":"owner"}'::jsonb,
   '{"full_name":"Owner A"}'::jsonb, now(), now(), '', '', '', ''),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'attorney-a@test.lexflow', now(),
   '{"firm_id":"10000000-0000-4000-8000-000000000001","role":"attorney"}'::jsonb,
   '{"full_name":"Attorney A"}'::jsonb, now(), now(), '', '', '', ''),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'owner-b@test.lexflow', now(),
   '{"firm_id":"10000000-0000-4000-8000-000000000002","role":"owner"}'::jsonb,
   '{"full_name":"Owner B"}'::jsonb, now(), now(), '', '', '', '')
on conflict (id) do nothing;

insert into public.clients (id, firm_id, name) values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Alpha Client'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Beta Client')
on conflict (id) do nothing;

insert into public.matters (id, firm_id, client_id, matter_number, title, created_by) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
   '30000000-0000-4000-8000-000000000001', 'A-001', 'Alpha assigned matter',
   '20000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   '30000000-0000-4000-8000-000000000001', 'A-002', 'Alpha unassigned matter',
   '20000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002',
   '30000000-0000-4000-8000-000000000002', 'B-001', 'Beta matter',
   '20000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;

insert into public.matter_members (firm_id, matter_id, user_id, access_level) values
  ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002', 'editor')
on conflict (matter_id, user_id) do nothing;

insert into public.invoices (id, firm_id, matter_id, number, status, total_cents, created_by) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', 'A-INV-1', 'sent', 100000,
   '20000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000002', 'A-INV-2', 'sent', 200000,
   '20000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002',
   '40000000-0000-4000-8000-000000000003', 'B-INV-1', 'sent', 300000,
   '20000000-0000-4000-8000-000000000003')
on conflict (id) do nothing;

select is((select count(*)::int from public.matters), 3, 'fixtures: postgres sees all matters');

-- ---------------------------------------------------------------------------
-- Owner A
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000001', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}',
  true
);

select is((select count(*)::int from public.firms), 1, 'owner sees exactly one firm');
select is((select count(*)::int from public.clients), 1, 'owner sees only their firm clients');

-- ---------------------------------------------------------------------------
-- Attorney A (assigned to matter A-001 only)
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated"}',
  true
);

select is((select count(*)::int from public.matters), 1, 'attorney sees only the assigned matter');
select is(
  (select count(*)::int from public.matters where id = '40000000-0000-4000-8000-000000000002'),
  0,
  'attorney cannot read an unassigned matter by id'
);
select is((select count(*)::int from public.invoices), 1, 'attorney sees billing only for the assigned matter');

select throws_ok(
  $$ insert into public.invoices (firm_id, matter_id, number, total_cents)
     values ('10000000-0000-4000-8000-000000000001',
             '40000000-0000-4000-8000-000000000001', 'A-INV-DENIED', 1000) $$,
  '42501',
  null,
  'attorney without billing.manage cannot create an invoice'
);

-- ---------------------------------------------------------------------------
-- Cross-firm integrity
-- ---------------------------------------------------------------------------

reset role;

select throws_ok(
  $$ insert into public.matters (firm_id, client_id, matter_number, title, created_by)
     values ('10000000-0000-4000-8000-000000000001',
             '30000000-0000-4000-8000-000000000002', 'CROSS-1', 'Cross-firm link', null) $$,
  '23503',
  null,
  'composite FK rejects a client from another firm'
);

-- ---------------------------------------------------------------------------
-- Owner B
-- ---------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000003', true);
select set_config(
  'request.jwt.claims',
  '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated"}',
  true
);

select is((select count(*)::int from public.matters), 1, 'owner B sees only firm B matters');

reset role;
select * from finish();
rollback;
