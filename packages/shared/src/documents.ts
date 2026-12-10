/**
 * Document storage contract shared by the renderer and the desktop shell.
 *
 * Object keys in the private `legal-documents` bucket are always:
 *
 *   <firm_id>/<matter_id|firm>/<document_id>/<file_name>
 *
 * The renderer never chooses the firm, matter or document id for a write: the
 * document-links Edge Function validates access and mints the path. These types
 * only describe the wire format.
 */

export const LEGAL_DOCUMENTS_BUCKET = 'legal-documents';

/** 25 MiB. Keep in sync with the bucket and the Edge Function. */
export const DOCUMENT_MAX_BYTES = 26_214_400;

export const DOCUMENT_ALLOWED_MIME_TYPES = [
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
  'image/tiff',
] as const;

export type DocumentMimeType = (typeof DOCUMENT_ALLOWED_MIME_TYPES)[number];

/** Convenience value for an `<input type="file" accept={...}>` attribute. */
export const DOCUMENT_ACCEPT_ATTRIBUTE = DOCUMENT_ALLOWED_MIME_TYPES.join(',');

export type DocumentVisibility = 'private' | 'matter' | 'firm';

export interface DocumentSummary {
  id: string;
  firmId: string;
  matterId: string | null;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  visibility: DocumentVisibility;
  uploadedBy: string | null;
  createdAt: string;
}

export interface DocumentUploadRequest {
  /** Must be a firm the signed-in user actively belongs to. */
  firmId: string;
  /** Omit or null for a document that is not attached to a matter. */
  matterId?: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Defaults to `matter` when matterId is set, otherwise `private`. */
  visibility?: DocumentVisibility;
}

export interface DocumentUploadTicket {
  bucket: string;
  /** Server-generated object key; never build this in the client. */
  path: string;
  /** Single-use signed upload token. Treat as a secret until used. */
  token: string;
  signedUrl: string;
  /** Supabase signed upload tickets are valid for two hours. */
  expiresInSeconds: number;
  document: DocumentSummary;
}

export interface DocumentDownloadTicket {
  /** Short-lived signed URL. Treat as a secret; do not log or persist it. */
  url: string;
  expiresInSeconds: number;
  document: DocumentSummary;
}

export const DOCUMENT_LINK_ERROR_CODES = [
  'invalid_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'subscription_required',
  'metadata_error',
  'storage_error',
  'unavailable',
  'internal_error',
] as const;

export type DocumentLinkErrorCode = (typeof DOCUMENT_LINK_ERROR_CODES)[number];

export interface DocumentLinkErrorBody {
  error: string;
  code?: DocumentLinkErrorCode;
}
