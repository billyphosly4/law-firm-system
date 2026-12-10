-- LexFlow local seed data
-- Demo login: avery@stone-hale.test / LexFlow!Demo1
-- Never use these credentials in production.

begin;

set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------

insert into public.plans (id, key, name, description, price_cents, billing_interval, features)
values
  ('b1000000-0000-4000-8000-000000000001', 'solo', 'Solo', 'One attorney, unlimited matters', 4900, 'month',
   '{"seats": 1, "documents": true, "billing": true}'::jsonb),
  ('b1000000-0000-4000-8000-000000000002', 'firm', 'Firm', 'Small firm workspace', 14900, 'month',
   '{"seats": 10, "documents": true, "billing": true, "audit_log": true}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Firm (created directly so demo users can share it via app_metadata)
-- ---------------------------------------------------------------------------

insert into public.firms (id, name, slug, billing_email)
values (
  '0f000000-0000-4000-8000-000000000001',
  'Stone & Hale LLP',
  'stone-hale',
  'billing@stone-hale.test'
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Auth users. handle_new_user() creates profiles and memberships.
-- firm_id/role come from raw_app_meta_data (service-controlled).
-- ---------------------------------------------------------------------------

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  (
    'a0000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'avery@stone-hale.test', crypt('LexFlow!Demo1', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"],"firm_id":"0f000000-0000-4000-8000-000000000001","role":"owner"}'::jsonb,
    '{"full_name":"Avery Stone"}'::jsonb, now(), now(), '', '', '', ''
  ),
  (
    'a0000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'priya@stone-hale.test', crypt('LexFlow!Demo2', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"],"firm_id":"0f000000-0000-4000-8000-000000000001","role":"attorney"}'::jsonb,
    '{"full_name":"Priya Raman"}'::jsonb, now(), now(), '', '', '', ''
  ),
  (
    'a0000000-0000-4000-8000-000000000003',
    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'marcus@stone-hale.test', crypt('LexFlow!Demo3', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"],"firm_id":"0f000000-0000-4000-8000-000000000001","role":"paralegal"}'::jsonb,
    '{"full_name":"Marcus Bell"}'::jsonb, now(), now(), '', '', '', ''
  )
on conflict (id) do nothing;

insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001',
   '{"sub":"a0000000-0000-4000-8000-000000000001","email":"avery@stone-hale.test","email_verified":true}'::jsonb,
   'email', now(), now(), now()),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002',
   '{"sub":"a0000000-0000-4000-8000-000000000002","email":"priya@stone-hale.test","email_verified":true}'::jsonb,
   'email', now(), now(), now()),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003',
   'a0000000-0000-4000-8000-000000000003',
   '{"sub":"a0000000-0000-4000-8000-000000000003","email":"marcus@stone-hale.test","email_verified":true}'::jsonb,
   'email', now(), now(), now())
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------

insert into public.clients (id, firm_id, name, kind, email, phone, created_by)
values
  ('c0000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'Northwind Trading Co.', 'company', 'billing@northwind.test', '+1 415 555 0140',
   'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'Jonah Hale', 'individual', 'jonah.hale@example.test', '+1 415 555 0182',
   'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000003', '0f000000-0000-4000-8000-000000000001',
   'Redwood Property Group', 'company', 'legal@redwood.test', '+1 415 555 0119',
   'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Matters (trigger grants the creator lead access)
-- ---------------------------------------------------------------------------

insert into public.matters (
  id, firm_id, client_id, matter_number, title, practice_area, status,
  opened_on, responsible_user_id, created_by
) values
  ('d0000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000001', '2026-0142',
   'Northwind — Series B financing', 'Corporate', 'open', current_date - 40,
   'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000002', '2026-0138',
   'Hale v. Meridian — motion to dismiss', 'Litigation', 'open', current_date - 25,
   'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000003', '0f000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-000000000003', '2026-0127',
   'Redwood lease negotiation', 'Real estate', 'pending', current_date - 12,
   'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

insert into public.matter_members (firm_id, matter_id, user_id, access_level, granted_by)
values
  ('0f000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000002', 'editor', 'a0000000-0000-4000-8000-000000000001'),
  ('0f000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002',
   'a0000000-0000-4000-8000-000000000002', 'lead', 'a0000000-0000-4000-8000-000000000001'),
  ('0f000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000003', 'viewer', 'a0000000-0000-4000-8000-000000000001')
on conflict (matter_id, user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Tasks and court events
-- ---------------------------------------------------------------------------

insert into public.tasks (id, firm_id, matter_id, title, status, priority, assigned_to, created_by, due_at)
values
  ('e0000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'Prepare board consents', 'in_progress', 'high',
   'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', now() + interval '2 days'),
  ('e0000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000002', 'File opposition brief', 'todo', 'urgent',
   'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', now() + interval '3 days'),
  ('e0000000-0000-4000-8000-000000000003', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'Compile cap table exhibits', 'todo', 'normal',
   'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', now() + interval '5 days')
on conflict (id) do nothing;

insert into public.court_events (id, firm_id, matter_id, title, event_type, starts_at, location, judge, created_by)
values
  ('e1000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000002', 'Motion hearing', 'hearing',
   now() + interval '7 days', 'Superior Court, Dept. 12', 'Hon. R. Alvarez',
   'a0000000-0000-4000-8000-000000000001'),
  ('e1000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'Board signing deadline', 'deadline',
   now() + interval '10 days', 'Firm office', null,
   'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------

insert into public.invoices (
  id, firm_id, matter_id, number, status, issued_on, due_on,
  subtotal_cents, tax_cents, total_cents, stripe_checkout_session_id, paid_at, created_by
) values
  ('f0000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'INV-2026-0042', 'sent',
   current_date - 10, current_date + 20, 450000, 0, 450000, null, null,
   'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000002', 'INV-2026-0041', 'paid',
   current_date - 30, current_date - 0, 127500, 0, 127500, 'cs_test_demo_paid',
   now() - interval '5 days', 'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000003', '0f000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000003', 'INV-2026-0043', 'draft',
   null, null, 98000, 0, 98000, null, null,
   'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

insert into public.invoice_items (id, firm_id, invoice_id, description, quantity, unit_amount_cents, amount_cents)
values
  ('f1000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-000000000001', 'Series B closing support', 12.50, 30000, 375000),
  ('f1000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-000000000001', 'Filing and disbursements', 1.00, 75000, 75000),
  ('f1000000-0000-4000-8000-000000000003', '0f000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-000000000002', 'Motion practice — research and drafting', 8.50, 15000, 127500),
  ('f1000000-0000-4000-8000-000000000004', '0f000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-000000000003', 'Lease review and negotiation', 4.00, 24500, 98000)
on conflict (id) do nothing;

insert into public.subscriptions (
  id, firm_id, plan_id, status, provider, provider_subscription_id, seats,
  current_period_start, current_period_end
) values (
  'b2000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
  'b1000000-0000-4000-8000-000000000002', 'active', 'stripe', 'sub_demo_lexflow', 3,
  now() - interval '10 days', now() + interval '20 days'
)
on conflict (id) do nothing;

insert into public.payments (
  id, firm_id, invoice_id, subscription_id, amount_cents, status, provider,
  provider_payment_id, description, paid_at, created_by
) values
  ('f2000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-000000000002', null, 127500, 'succeeded', 'stripe',
   'pi_demo_paid', 'Invoice INV-2026-0041', now() - interval '5 days',
   'a0000000-0000-4000-8000-000000000001'),
  ('f2000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   null, 'b2000000-0000-4000-8000-000000000001', 14900, 'succeeded', 'stripe',
   'pi_demo_subscription', 'Firm plan — monthly', now() - interval '10 days',
   'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Audit entries
-- ---------------------------------------------------------------------------

insert into public.audit_logs (id, firm_id, actor_id, action, entity_type, entity_id, metadata)
values
  ('a9000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', 'matter.created', 'matter',
   'd0000000-0000-4000-8000-000000000001', '{"matter_number":"2026-0142"}'::jsonb),
  ('a9000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000001', 'invoice.sent', 'invoice',
   'f0000000-0000-4000-8000-000000000001', '{"number":"INV-2026-0042"}'::jsonb)
on conflict (id) do nothing;

commit;
