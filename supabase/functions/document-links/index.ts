import { json, preflight, requireString } from '../_shared/http.ts';
import { createUserClient } from '../_shared/supabase.ts';
import { writeDocumentAudit } from '../_shared/audit.ts';
import {
  DOCUMENTS_BUCKET,
  UPLOAD_TICKET_TTL_SECONDS,
  documentStoragePath,
  downloadTtlSeconds,
  normalizeFileName,
  parseVisibility,
  requireMimeType,
  requireSize,
  requireUuid,
  type DocumentVisibility,
} from '../_shared/documents.ts';

type UserClient = ReturnType<typeof createUserClient>;

class LinkError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LinkError';
  }
}

interface DocumentRow {
  id: string;
  firm_id: string;
  matter_id: string | null;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  visibility: DocumentVisibility;
  uploaded_by: string | null;
  created_at: string;
}

function documentSummary(row: DocumentRow) {
  return {
    id: row.id,
    firmId: row.firm_id,
    matterId: row.matter_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    visibility: row.visibility,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  };
}

async function rpcFlag(
  client: UserClient,
  fn: string,
  args: Record<string, unknown>,
  label: string,
): Promise<boolean> {
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    console.error(`[document-links] ${label} check failed`, { code: error.code });
    throw new LinkError(500, 'internal_error', 'Could not verify access');
  }
  return data === true;
}

async function hasPermission(
  client: UserClient,
  firmId: string,
  permission: string,
): Promise<boolean> {
  return rpcFlag(
    client,
    'has_firm_permission',
    { target_firm_id: firmId, target_permission: permission },
    `permission ${permission}`,
  );
}

async function handleDownload(
  client: UserClient,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  let documentId: string;
  try {
    documentId = requireUuid(body.documentId, 'documentId');
  } catch (error) {
    throw new LinkError(
      400,
      'invalid_request',
      error instanceof Error ? error.message : 'Invalid request',
    );
  }

  // RLS already hides rows the caller cannot see; a missing row is reported as
  // 404 so the function never confirms that a document exists elsewhere.
  const { data, error } = await client
    .from('documents')
    .select(
      'id, firm_id, matter_id, storage_bucket, storage_path, file_name, mime_type, size_bytes, visibility, uploaded_by, created_at',
    )
    .eq('id', documentId)
    .maybeSingle();

  if (error) {
    console.error('[document-links] document lookup failed', { code: error.code });
    throw new LinkError(500, 'internal_error', 'Could not load the document');
  }

  const document = data as DocumentRow | null;
  if (!document) throw new LinkError(404, 'not_found', 'Document not found');
  if (document.storage_bucket !== DOCUMENTS_BUCKET) {
    throw new LinkError(409, 'unavailable', 'Document storage is unavailable');
  }

  // Explicit checks on top of RLS: tenure, entitlement, and row-level role.
  if (
    !(await rpcFlag(
      client,
      'is_firm_member',
      { target_firm_id: document.firm_id },
      'membership',
    ))
  ) {
    throw new LinkError(403, 'forbidden', 'You are not an active firm member');
  }

  if (
    !(await rpcFlag(
      client,
      'firm_has_document_entitlement',
      { target_firm_id: document.firm_id },
      'document entitlement',
    ))
  ) {
    throw new LinkError(
      402,
      'subscription_required',
      'An active plan with documents is required',
    );
  }

  if (document.visibility === 'firm') {
    if (!(await hasPermission(client, document.firm_id, 'documents.read_all'))) {
      throw new LinkError(403, 'forbidden', 'You cannot read firm-wide documents');
    }
  } else if (document.visibility === 'matter') {
    const allowed =
      document.matter_id !== null &&
      (await rpcFlag(
        client,
        'can_access_matter',
        {
          target_firm_id: document.firm_id,
          target_matter_id: document.matter_id,
        },
        'matter access',
      ));
    if (!allowed) {
      throw new LinkError(403, 'forbidden', 'You cannot access this matter');
    }
  } else if (document.uploaded_by !== userId) {
    throw new LinkError(403, 'forbidden', 'This document is private');
  }

  const ttl = downloadTtlSeconds();
  const { data: signed, error: signError } = await client.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(document.storage_path, ttl, { download: true });

  if (signError || !signed) {
    console.error('[document-links] download signing failed', {
      code: signError?.name ?? 'unknown',
    });
    throw new LinkError(502, 'storage_error', 'Could not create a download link');
  }

  await writeDocumentAudit({
    firmId: document.firm_id,
    actorId: userId,
    action: 'document.download_url_issued',
    documentId: document.id,
    metadata: {
      surface: 'edge.document-links',
      expires_in_seconds: ttl,
      visibility: document.visibility,
      matter_id: document.matter_id,
    },
  });

  return json({
    url: signed.signedUrl,
    expiresInSeconds: ttl,
    document: documentSummary(document),
  });
}

interface UploadInput {
  firmId: string;
  matterId: string | null;
  visibility: DocumentVisibility;
  mimeType: string;
  sizeBytes: number;
  displayName: string;
  storageName: string;
}

function parseUploadBody(body: Record<string, unknown>): UploadInput {
  try {
    const firmId = requireUuid(body.firmId, 'firmId');
    const matterId =
      body.matterId === undefined || body.matterId === null
        ? null
        : requireUuid(body.matterId, 'matterId');
    const visibility = parseVisibility(body.visibility, matterId);
    const mimeType = requireMimeType(body.mimeType);
    const sizeBytes = requireSize(body.sizeBytes);
    const { displayName, storageName } = normalizeFileName(body.fileName);

    return { firmId, matterId, visibility, mimeType, sizeBytes, displayName, storageName };
  } catch (error) {
    throw new LinkError(
      400,
      'invalid_request',
      error instanceof Error ? error.message : 'Invalid request',
    );
  }
}

async function handleUpload(
  client: UserClient,
  userId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const { firmId, matterId, visibility, mimeType, sizeBytes, displayName, storageName } =
    parseUploadBody(body);

  if (
    !(await rpcFlag(
      client,
      'is_firm_member',
      { target_firm_id: firmId },
      'membership',
    ))
  ) {
    throw new LinkError(403, 'forbidden', 'You are not an active firm member');
  }

  if (
    !(await rpcFlag(
      client,
      'firm_has_document_entitlement',
      { target_firm_id: firmId },
      'document entitlement',
    ))
  ) {
    throw new LinkError(
      402,
      'subscription_required',
      'An active plan with documents is required',
    );
  }

  if (!(await hasPermission(client, firmId, 'documents.upload'))) {
    throw new LinkError(403, 'forbidden', 'You cannot upload documents');
  }

  if (visibility === 'firm') {
    if (!(await hasPermission(client, firmId, 'documents.read_all'))) {
      throw new LinkError(
        403,
        'forbidden',
        'Only firm-wide document readers can publish firm documents',
      );
    }
  }

  if (matterId) {
    const allowed = await rpcFlag(
      client,
      'can_access_matter',
      { target_firm_id: firmId, target_matter_id: matterId },
      'matter access',
    );
    if (!allowed) {
      throw new LinkError(403, 'forbidden', 'You cannot access this matter');
    }
  }

  const documentId = crypto.randomUUID();
  const path = documentStoragePath(firmId, matterId, documentId, storageName);

  // Sign first, then register metadata. If the insert fails, the unused ticket
  // can only write one path, and a file without a documents row is unreadable.
  const { data: ticket, error: signError } = await client.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUploadUrl(path, { upsert: false });

  if (signError || !ticket) {
    console.error('[document-links] upload signing failed', {
      code: signError?.name ?? 'unknown',
    });
    throw new LinkError(502, 'storage_error', 'Could not create an upload link');
  }

  const { data: inserted, error: insertError } = await client
    .from('documents')
    .insert({
      id: documentId,
      firm_id: firmId,
      matter_id: matterId,
      uploaded_by: userId,
      file_name: displayName,
      storage_bucket: DOCUMENTS_BUCKET,
      storage_path: path,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      visibility,
    })
    .select(
      'id, firm_id, matter_id, storage_bucket, storage_path, file_name, mime_type, size_bytes, visibility, uploaded_by, created_at',
    )
    .single();

  if (insertError || !inserted) {
    console.error('[document-links] document insert failed', {
      code: insertError?.code ?? 'unknown',
    });
    throw new LinkError(500, 'metadata_error', 'Could not register the document');
  }

  await writeDocumentAudit({
    firmId,
    actorId: userId,
    action: 'document.upload_url_issued',
    documentId,
    metadata: {
      surface: 'edge.document-links',
      visibility,
      matter_id: matterId,
      mime_type: mimeType,
      size_bytes: sizeBytes,
    },
  });

  return json(
    {
      bucket: DOCUMENTS_BUCKET,
      path,
      token: ticket.token,
      signedUrl: ticket.signedUrl,
      expiresInSeconds: UPLOAD_TICKET_TTL_SECONDS,
      document: documentSummary(inserted as DocumentRow),
    },
    201,
  );
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed', code: 'invalid_request' }, 405);
  }

  const authorization = req.headers.get('Authorization');
  if (!authorization) {
    return json({ error: 'Missing Authorization header', code: 'unauthorized' }, 401);
  }

  const accessToken = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!accessToken) {
    return json({ error: 'Missing bearer token', code: 'unauthorized' }, 401);
  }

  const client = createUserClient(authorization);
  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser(accessToken);

  if (authError || !user) {
    return json({ error: 'Invalid session', code: 'unauthorized' }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Invalid JSON body', code: 'invalid_request' }, 400);
  }

  try {
    const action = requireString(body.action, 'action');
    if (action === 'download') {
      return await handleDownload(client, user.id, body);
    }
    if (action === 'upload') {
      return await handleUpload(client, user.id, body);
    }
    throw new LinkError(400, 'invalid_request', 'action must be upload or download');
  } catch (error) {
    if (error instanceof LinkError) {
      return json({ error: error.message, code: error.code }, error.status);
    }
    console.error('[document-links] unexpected failure', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return json({ error: 'Internal server error', code: 'internal_error' }, 500);
  }
});
