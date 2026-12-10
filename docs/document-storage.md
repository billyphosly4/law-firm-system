# Legal document storage

LexFlow stores document bytes in a **private** Supabase Storage bucket and keeps
searchable metadata in `public.documents`. The client never receives a
service-role key, never chooses its own storage path, and never reads another
firm's files.

## Bucket and object keys

| Setting | Value |
| --- | --- |
| Bucket | `legal-documents` |
| Public | `false` |
| Object size limit | 25 MiB |
| MIME allowlist | PDF, Word, Excel, PowerPoint, RTF, plain text, CSV, EML, PNG/JPEG/WebP/TIFF |

Every object key has exactly four segments:

```
<firm_id>/<matter_id|firm>/<document_id>/<file_name>
```

- `firm_id` and `document_id` are UUIDs.
- `matter_id` is a UUID for a matter-scoped file, or the literal `firm` when the
  document is not attached to a matter.
- `document_id` must equal `public.documents.id`.
- `file_name` is a sanitized display name; the original is stored in
  `documents.file_name`.

A database trigger (`documents_validate_storage_path`) enforces that the path's
firm, matter and document ids match the metadata row, and that the storage
identity is immutable. A file whose metadata row is missing is unreadable.

## Authorization layers

### 1. Storage RLS (`storage.objects`)

Created in `supabase/migrations/20261210090700_storage_documents.sql`.

| Policy | Helper | Rule |
| --- | --- | --- |
| `legal_documents_select` | `can_read_document_object` | The caller must see the matching `documents` row, be an active member of its firm, have document entitlement, and pass the row's visibility rule (`private` = uploader, `matter` = matter access, `firm` = `documents.read_all`). |
| `legal_documents_insert` | `can_upload_document_object` | Path must be well formed, inside the caller's firm, on an accessible matter (or firm scope), with `documents.upload` and an active document entitlement. |
| `legal_documents_update` / `delete` | `can_manage_document_object` | `documents.manage` plus matter access; firm-scope objects also require `documents.read_all`. |

There is no policy for `anon`. All helpers are `SECURITY DEFINER` with an empty
`search_path`, and they resolve the caller through `auth.uid()` and
`firm_members`. A client-supplied `firm_id` is only accepted when the caller is
already an active member of that firm.

### 2. Edge Function (`document-links`)

The function performs the same checks in a friendlier order and returns stable
error codes. It is the only supported way for the renderer to obtain a URL.

Order for a download:

1. Verify the bearer token with GoTrue.
2. Load the `documents` row through the **caller-scoped** client (RLS applies).
   A row the caller cannot see is a `404`.
3. `is_firm_member(firm_id)` → `403`.
4. `firm_has_document_entitlement(firm_id)` → `402 subscription_required`.
5. Row visibility: `private` → uploader only; `matter` → `can_access_matter`;
   `firm` → `documents.read_all`.
6. `createSignedUrl(path, ttl, { download: true })` through the caller-scoped
   client, so storage RLS runs again.
7. Append a non-sensitive audit row.

Order for an upload:

1. Validate body: UUID firm/matter, allowlisted MIME, integer size, safe file
   name, visibility compatible with the matter.
2. Membership, document entitlement, `documents.upload`.
3. `documents.read_all` when publishing a firm-visible document.
4. `can_access_matter` when a matter is supplied.
5. Generate `documentId` and the object key **server-side**.
6. `createSignedUploadUrl(path, { upsert: false })`.
7. Insert the `documents` row through the caller-scoped client.
8. Append a non-sensitive audit row and return the ticket.

The ticket contains `bucket`, `path`, `token` and `signedUrl`. Upload with
`supabase.storage.from(bucket).uploadToSignedUrl(path, token, file)`. Signed
upload tokens are fixed at **two hours** by Supabase; they are single-path and
upsert-disabled, and are issued just-in-time. Download URLs default to **60
seconds** and are clamped to 30–300 seconds by `DOCUMENT_DOWNLOAD_TTL_SECONDS`.

## Audit entries

`document-links` writes with the service role because most roles do not hold
`audit.write`, but only after it has authorized the caller.

| Action | Metadata |
| --- | --- |
| `document.download_url_issued` | `surface`, `expires_in_seconds`, `visibility`, `matter_id` |
| `document.upload_url_issued` | `surface`, `visibility`, `matter_id`, `mime_type`, `size_bytes` |

Never recorded: file contents, original file names, storage paths, signed URLs,
tokens, or request bodies. Audit failures are logged without row data and do not
block the download/upload; a failed audit is visible in function logs.

Direct Storage API calls made by a member are still gated by the policies above,
but only `document-links` writes the URL-issuance audit entry. Route all client
access through `apps/web/src/lib/documents.ts` so the trail stays complete.

## Client usage

```ts
import {
  fetchDocumentBlob,
  uploadNewDocument,
} from './lib/documents';

// Upload (size, MIME, permission, matter access and entitlement are rechecked
// by the Edge Function).
const ticket = await uploadNewDocument({
  firmId,
  matterId,
  visibility: 'matter',
  file,
});

// Download into memory; never navigate the Electron window to the signed URL.
const { blob, fileName } = await fetchDocumentBlob(documentId);
const objectUrl = URL.createObjectURL(blob);
```

The Electron navigation guard would block a signed Supabase URL as a top-level
navigation, so the renderer must fetch the blob and use an object URL.

## Failure and cleanup notes

- **Orphaned objects:** a ticket is signed before the metadata row is inserted.
  If the insert fails, the object (if uploaded) has no row and is unreadable.
  Deleting a matter or firm cascades `documents` rows but cannot delete Storage
  objects from SQL, so those also become unreadable orphans. Run a scheduled
  reconciliation job that lists the bucket and removes keys with no
  `documents` row (or use a background worker that deletes objects before the
  cascade).
- **Revoked membership:** an upload token issued before revocation remains valid
  for up to two hours. Keep seats and membership changes audited; revoke the
  user's sessions immediately on removal.
- **MIME spoofing:** the bucket allowlist checks the declared content type, not
  file magic. Add malware scanning (for example a queue-driven ClamAV worker)
  before legal teams open untrusted files.
- **Rate limiting:** `document-links` has no per-user throttle. Put Supabase's
  built-in function rate limits or an API gateway in front of it before
  production launch.
- **Deleting a document:** remove the storage object first (`documents.manage`),
  then delete the metadata row. If the row is deleted first, the storage delete
  policy can no longer resolve it.
