import {
  DOCUMENT_ALLOWED_MIME_TYPES,
  DOCUMENT_LINK_ERROR_CODES,
  DOCUMENT_MAX_BYTES,
  type DocumentDownloadTicket,
  type DocumentLinkErrorBody,
  type DocumentLinkErrorCode,
  type DocumentMimeType,
  type DocumentUploadRequest,
  type DocumentUploadTicket,
  type DocumentVisibility,
} from '@lexflow/shared';
import { supabase, supabaseConfigError } from './supabase';

export type DocumentClientErrorCode =
  | DocumentLinkErrorCode
  | 'not_configured'
  | 'network_error'
  | 'storage_upload_failed'
  | 'download_failed';

export class DocumentLinkError extends Error {
  constructor(
    readonly code: DocumentClientErrorCode,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'DocumentLinkError';
  }
}

function getClient() {
  if (!supabase) {
    throw new DocumentLinkError(
      'not_configured',
      0,
      supabaseConfigError ?? 'Supabase is not configured.',
    );
  }
  return supabase;
}

function isLinkErrorCode(value: string): value is DocumentLinkErrorCode {
  return (DOCUMENT_LINK_ERROR_CODES as readonly string[]).includes(value);
}

async function invokeDocumentLinks<T>(payload: Record<string, unknown>): Promise<T> {
  const client = getClient();
  const { data, error } = await client.functions.invoke('document-links', {
    body: payload,
  });

  if (error) {
    let status = 502;
    let code: DocumentClientErrorCode = 'network_error';
    let message = 'Could not reach the document service.';

    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      status = context.status;
      code = 'internal_error';
      try {
        const body = (await context.json()) as Partial<DocumentLinkErrorBody>;
        if (typeof body.error === 'string' && body.error.length > 0) {
          message = body.error;
        }
        if (typeof body.code === 'string' && isLinkErrorCode(body.code)) {
          code = body.code;
        }
      } catch {
        // The function returned a non-JSON error body.
      }
    }

    throw new DocumentLinkError(code, status, message);
  }

  if (!data || typeof data !== 'object') {
    throw new DocumentLinkError(
      'internal_error',
      502,
      'The document service returned an unexpected response.',
    );
  }

  const body = data as Partial<DocumentLinkErrorBody>;
  if (typeof body.error === 'string' && body.error.length > 0) {
    throw new DocumentLinkError(
      body.code && isLinkErrorCode(body.code) ? body.code : 'internal_error',
      statusForCode(body.code),
      body.error,
    );
  }

  return data as T;
}

function statusForCode(code: string | undefined): number {
  switch (code) {
    case 'invalid_request':
      return 400;
    case 'unauthorized':
      return 401;
    case 'subscription_required':
      return 402;
    case 'forbidden':
      return 403;
    case 'not_found':
      return 404;
    case 'unavailable':
      return 409;
    case 'storage_error':
      return 502;
    default:
      return 500;
  }
}

/** Ask the Edge Function for a short-lived download URL. */
export function requestDocumentDownload(
  documentId: string,
): Promise<DocumentDownloadTicket> {
  return invokeDocumentLinks<DocumentDownloadTicket>({
    action: 'download',
    documentId,
  });
}

/** Ask the Edge Function for a single-path signed upload ticket. */
export function requestDocumentUpload(
  input: DocumentUploadRequest,
): Promise<DocumentUploadTicket> {
  return invokeDocumentLinks<DocumentUploadTicket>({
    action: 'upload',
    firmId: input.firmId,
    matterId: input.matterId ?? null,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    visibility: input.visibility,
  });
}

export interface UploadNewDocumentInput {
  firmId: string;
  matterId?: string | null;
  visibility?: DocumentVisibility;
  file: File;
  /** Defaults to file.name; the server stores it as display metadata only. */
  fileName?: string;
}

/**
 * Upload a file through a signed ticket, after an early client-side check.
 * The server remains authoritative for size, MIME, path, permissions and
 * subscription entitlement.
 */
export async function uploadNewDocument(
  input: UploadNewDocumentInput,
): Promise<DocumentUploadTicket> {
  const mimeType = (input.file.type || '').toLowerCase();

  if (input.file.size <= 0) {
    throw new DocumentLinkError('invalid_request', 0, 'The file is empty.');
  }
  if (input.file.size > DOCUMENT_MAX_BYTES) {
    throw new DocumentLinkError(
      'invalid_request',
      0,
      'The file is larger than the 25 MiB limit.',
    );
  }
  if (!DOCUMENT_ALLOWED_MIME_TYPES.includes(mimeType as DocumentMimeType)) {
    throw new DocumentLinkError(
      'invalid_request',
      0,
      'This file type is not allowed for legal documents.',
    );
  }

  const ticket = await requestDocumentUpload({
    firmId: input.firmId,
    matterId: input.matterId ?? null,
    visibility: input.visibility,
    fileName: input.fileName ?? input.file.name,
    mimeType,
    sizeBytes: input.file.size,
  });

  const client = getClient();
  const { error } = await client.storage
    .from(ticket.bucket)
    .uploadToSignedUrl(ticket.path, ticket.token, input.file, {
      contentType: mimeType,
      upsert: false,
    });

  if (error) {
    throw new DocumentLinkError(
      'storage_upload_failed',
      0,
      'The file could not be uploaded. Request a new upload link and try again.',
    );
  }

  return ticket;
}

export interface DownloadedDocument {
  blob: Blob;
  fileName: string;
  mimeType: string;
}

/**
 * Fetch a signed download URL into a Blob. Use an object URL for previews or
 * `<a download>`; never navigate the Electron window to the signed URL.
 */
export async function fetchDocumentBlob(
  documentId: string,
): Promise<DownloadedDocument> {
  const ticket = await requestDocumentDownload(documentId);
  const response = await fetch(ticket.url);

  if (!response.ok) {
    throw new DocumentLinkError(
      'download_failed',
      response.status,
      'The document could not be downloaded.',
    );
  }

  const blob = await response.blob();
  return {
    blob,
    fileName: ticket.document.fileName,
    mimeType: ticket.document.mimeType ?? blob.type,
  };
}
