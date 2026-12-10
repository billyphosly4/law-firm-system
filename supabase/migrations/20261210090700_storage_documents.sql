-- ============================================================================
-- LexFlow — private legal document storage
-- ============================================================================
-- Bucket: legal-documents (private, 25 MiB per object).
--
-- Canonical object key (exactly four segments):
--
--   <firm_id>/<matter_id|firm>/<document_id>/<file_name>
--
--   * firm_id and document_id are UUIDs.
--   * matter_id is a UUID for matter-scoped files, or the literal `firm` when
--     the file is not attached to a matter.
--   * document_id must equal documents.id, so an object can never be pointed
--     at another document's metadata row.
--
-- Access is enforced twice:
--   1. Storage RLS on storage.objects (path + documents row + entitlement).
--   2. The document-links Edge Function, which checks membership, role,
--      matter scope and subscription entitlement before signing a URL.
--
-- Nothing here trusts a client-supplied firm_id: the path is parsed server-side
-- and every helper resolves auth.uid() through firm_members.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Private bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'legal-documents',
  'legal-documents',
  false,
  26214400, -- 25 MiB; keep in sync with DOCUMENT_MAX_BYTES in the Edge Function
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/rtf',
    'text/plain',
    'text/csv',
    'message/rfc822',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/tiff'
  ]::text[]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- New metadata rows default to the private bucket.
alter table public.documents
  alter column storage_bucket set default 'legal-documents';

-- Storage reads look documents up by (bucket, path) without a firm_id prefix.
create index if not exists documents_bucket_path_idx
  on public.documents (storage_bucket, storage_path);

-- ---------------------------------------------------------------------------
-- Path parsing helpers
-- ---------------------------------------------------------------------------
-- These are deliberately total: malformed input returns NULL/false instead of
-- raising, because a policy must never error while evaluating a rogue object
-- name (that would turn a listing into a 500).

create or replace function public.storage_path_firm_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 1)
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(object_name, '/', 1)::uuid
  end;
$$;

create or replace function public.storage_path_matter_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 2)
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(object_name, '/', 2)::uuid
  end;
$$;

create or replace function public.storage_path_document_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 3)
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(object_name, '/', 3)::uuid
  end;
$$;

create or replace function public.storage_path_is_firm_scope(object_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select split_part(object_name, '/', 2) = 'firm';
$$;

create or replace function public.storage_path_is_well_formed(object_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select array_length(string_to_array(object_name, '/'), 1) = 4
     and split_part(object_name, '/', 4) <> ''
     and public.storage_path_firm_id(object_name) is not null
     and public.storage_path_document_id(object_name) is not null
     and (
       public.storage_path_is_firm_scope(object_name)
       or public.storage_path_matter_id(object_name) is not null
     );
$$;

-- ---------------------------------------------------------------------------
-- Subscription entitlement
-- ---------------------------------------------------------------------------
-- Documents are a paid feature: the firm needs a trialing/active subscription
-- whose plan explicitly enables documents. A firm without a plan row, or with
-- past_due/canceled billing, gets no signed URLs and no storage access.

create or replace function public.firm_has_document_entitlement(target_firm_id uuid)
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
      and s.status in ('trialing', 'active')
      and (s.current_period_end is null or s.current_period_end > now())
      and p.active
      and p.features @> '{"documents": true}'::jsonb
  );
$$;

-- ---------------------------------------------------------------------------
-- Storage authorization helpers
-- ---------------------------------------------------------------------------

-- Reads are row-based: the caller must be able to see the documents row that
-- owns this exact object. A file with no metadata row is unreadable, which
-- also makes abandoned/partial uploads harmless.
create or replace function public.can_read_document_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    where d.storage_bucket = p_bucket_id
      and d.storage_path = p_object_name
      and d.firm_id = public.storage_path_firm_id(p_object_name)
      and (
        (
          d.matter_id is null
          and public.storage_path_is_firm_scope(p_object_name)
        )
        or (
          d.matter_id is not null
          and d.matter_id = public.storage_path_matter_id(p_object_name)
        )
      )
      and public.is_firm_member(d.firm_id)
      and public.firm_has_document_entitlement(d.firm_id)
      and (
        d.uploaded_by = auth.uid()
        or (
          d.visibility = 'firm'
          and public.has_firm_permission(d.firm_id, 'documents.read_all')
        )
        or (
          d.visibility = 'matter'
          and d.matter_id is not null
          and public.can_access_matter(d.firm_id, d.matter_id)
        )
      )
  );
$$;

-- Uploads are path-based because the metadata row is inserted immediately after
-- the signed upload ticket is issued. The path must stay inside the firm and,
-- for matter paths, inside a matter the caller can access.
create or replace function public.can_upload_document_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_bucket_id = 'legal-documents'
    and public.storage_path_is_well_formed(p_object_name)
    and public.is_firm_member(public.storage_path_firm_id(p_object_name))
    and public.firm_has_document_entitlement(public.storage_path_firm_id(p_object_name))
    and public.has_firm_permission(
      public.storage_path_firm_id(p_object_name),
      'documents.upload'
    )
    and (
      public.storage_path_is_firm_scope(p_object_name)
      or public.can_access_matter(
        public.storage_path_firm_id(p_object_name),
        public.storage_path_matter_id(p_object_name)
      )
    );
$$;

-- Update/delete of stored bytes. Firm-scope objects require read_all because
-- otherwise the caller cannot even see them; matter-scope objects require
-- access to that matter.
create or replace function public.can_manage_document_object(p_bucket_id text, p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_bucket_id = 'legal-documents'
    and public.storage_path_is_well_formed(p_object_name)
    and public.is_firm_member(public.storage_path_firm_id(p_object_name))
    and public.firm_has_document_entitlement(public.storage_path_firm_id(p_object_name))
    and public.has_firm_permission(
      public.storage_path_firm_id(p_object_name),
      'documents.manage'
    )
    and (
      (
        public.storage_path_is_firm_scope(p_object_name)
        and public.has_firm_permission(
          public.storage_path_firm_id(p_object_name),
          'documents.read_all'
        )
      )
      or (
        not public.storage_path_is_firm_scope(p_object_name)
        and public.can_access_matter(
          public.storage_path_firm_id(p_object_name),
          public.storage_path_matter_id(p_object_name)
        )
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- Metadata / path integrity
-- ---------------------------------------------------------------------------
-- The documents row is the authority for reads. This trigger keeps the row and
-- the object key in lockstep and makes the storage identity immutable, so a
-- document cannot be re-pointed at another file after upload.

create or replace function public.validate_document_storage_path()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  path_firm_id uuid;
  path_matter_id uuid;
  path_document_id uuid;
begin
  if new.storage_bucket <> 'legal-documents' then
    raise exception 'Unsupported document bucket: %', new.storage_bucket
      using errcode = '22023';
  end if;

  if not public.storage_path_is_well_formed(new.storage_path) then
    raise exception 'Invalid document storage path'
      using errcode = '22023';
  end if;

  path_firm_id := public.storage_path_firm_id(new.storage_path);
  path_matter_id := public.storage_path_matter_id(new.storage_path);
  path_document_id := public.storage_path_document_id(new.storage_path);

  if path_firm_id is distinct from new.firm_id then
    raise exception 'Document path is outside the firm scope'
      using errcode = '22023';
  end if;

  if path_document_id is distinct from new.id then
    raise exception 'Document path does not match the document id'
      using errcode = '22023';
  end if;

  if new.matter_id is null then
    if not public.storage_path_is_firm_scope(new.storage_path) then
      raise exception 'Firm-level documents must use the firm path scope'
        using errcode = '22023';
    end if;
  elsif path_matter_id is distinct from new.matter_id then
    raise exception 'Document path is outside the matter scope'
      using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.firm_id is distinct from old.firm_id
       or new.storage_bucket is distinct from old.storage_bucket
       or new.storage_path is distinct from old.storage_path then
      raise exception 'Document storage identity is immutable'
        using errcode = '22023';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists documents_validate_storage_path on public.documents;
create trigger documents_validate_storage_path
  before insert or update on public.documents
  for each row execute function public.validate_document_storage_path();

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------

revoke all on function public.storage_path_firm_id(text) from public;
revoke all on function public.storage_path_matter_id(text) from public;
revoke all on function public.storage_path_document_id(text) from public;
revoke all on function public.storage_path_is_firm_scope(text) from public;
revoke all on function public.storage_path_is_well_formed(text) from public;
revoke all on function public.firm_has_document_entitlement(uuid) from public;
revoke all on function public.can_read_document_object(text, text) from public;
revoke all on function public.can_upload_document_object(text, text) from public;
revoke all on function public.can_manage_document_object(text, text) from public;
revoke all on function public.validate_document_storage_path() from public;

grant execute on function public.storage_path_firm_id(text) to authenticated, service_role;
grant execute on function public.storage_path_matter_id(text) to authenticated, service_role;
grant execute on function public.storage_path_document_id(text) to authenticated, service_role;
grant execute on function public.storage_path_is_firm_scope(text) to authenticated, service_role;
grant execute on function public.storage_path_is_well_formed(text) to authenticated, service_role;
grant execute on function public.firm_has_document_entitlement(uuid) to authenticated, service_role;
grant execute on function public.can_read_document_object(text, text) to authenticated, service_role;
grant execute on function public.can_upload_document_object(text, text) to authenticated, service_role;
grant execute on function public.can_manage_document_object(text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Storage RLS policies
-- ---------------------------------------------------------------------------
-- storage.objects has RLS enabled by Supabase. There is no policy for anon, so
-- unauthenticated requests are denied before any helper runs.

drop policy if exists legal_documents_select on storage.objects;
create policy legal_documents_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'legal-documents'
    and public.can_read_document_object(bucket_id, name)
  );

drop policy if exists legal_documents_insert on storage.objects;
create policy legal_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'legal-documents'
    and public.can_upload_document_object(bucket_id, name)
  );

drop policy if exists legal_documents_update on storage.objects;
create policy legal_documents_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'legal-documents'
    and public.can_manage_document_object(bucket_id, name)
  )
  with check (
    bucket_id = 'legal-documents'
    and public.can_manage_document_object(bucket_id, name)
  );

drop policy if exists legal_documents_delete on storage.objects;
create policy legal_documents_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'legal-documents'
    and public.can_manage_document_object(bucket_id, name)
  );

comment on table public.documents is
  'Document metadata. Storage keys are <firm_id>/<matter_id|firm>/<document_id>/<file_name> in the private legal-documents bucket.';
