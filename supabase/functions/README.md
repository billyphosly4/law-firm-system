# LexFlow Edge Functions

All privileged operations live here. None of these secrets may ever appear in
`apps/web`, `apps/desktop`, or a `VITE_*` variable.

## Secrets

```bash
supabase secrets set \
  STRIPE_SECRET_KEY=sk_test_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  APP_URL=http://localhost:5173 \
  APP_REDIRECT_URL=http://localhost:5173/reset-password \
  DOCUMENT_DOWNLOAD_TTL_SECONDS=60
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`), and
`SUPABASE_SERVICE_ROLE_KEY` are injected into the Edge runtime by Supabase. The
service-role key is read only inside `_shared/supabase.ts` and used only after
the caller has been authorized.

## Functions

| Function | JWT | Purpose |
| --- | --- | --- |
| `invite-user` | required | Owner/admin invites a member; sets trusted `app_metadata` consumed by `handle_new_user()`. |
| `create-checkout-session` | required | Creates a Stripe Checkout session from the database invoice total. |
| `stripe-webhook` | **disabled** | Verifies the Stripe signature and settles the invoice/payment with the service role. |
| `document-links` | required | Issues short-lived signed upload/download tickets for the private `legal-documents` bucket. |

## Deploy

```bash
supabase functions deploy invite-user
supabase functions deploy create-checkout-session
supabase functions deploy stripe-webhook
supabase functions deploy document-links
```

Configure the Stripe webhook endpoint as:

```
https://<project-ref>.supabase.co/functions/v1/stripe-webhook
```

Subscribe to `checkout.session.completed` and
`checkout.session.async_payment_succeeded`.

## Trust boundaries

- The renderer sends only its user JWT and an invoice id.
- Amounts, firm ids and permissions are re-read from Postgres under RLS.
- Stripe secrets are used only in `create-checkout-session` / `stripe-webhook`.
- `verify_jwt = false` is set **only** for the signature-verified webhook in
  `supabase/config.toml`.
- `document-links` never receives a storage path from the client: it derives the
  path from the caller's firm, matter and a fresh document id.

## Documents

See [`docs/document-storage.md`](../../docs/document-storage.md) for the bucket
layout, storage policies, signed URL flow and audit rules.
