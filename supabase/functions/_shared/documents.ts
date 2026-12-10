/**
 * Shared document constants and validation for the document-links function.
 *
 * Keep the bucket name, byte limit and MIME list in sync with
 * supabase/migrations/20261210090700_storage_documents.sql.
 */

export const DOCUMENTS_BUCKET = 'legal-documents';
export const DOCUMENT_MAX_BYTES = 26_214_400; // 25 MiB
export const DEFAULT_DOWNLOAD_TTL_SECONDS = 60;
export const MIN_DOWNLOAD_TTL_SECONDS = 30;
export const MAX_DOWNLOAD_TTL_SECONDS = 300;

/**
 * Supabase signed upload tokens are fixed at two hours. The ticket is still
 * single-path and upsert-disabled, and the function issues it on demand.
 */
export const UPLOAD_TICKET_TTL_SECONDS = 2 * 60 * 60;

export type DocumentVisibility = 'private' | 'matter' | 'firm';

export const DOCUMENT_MIME_TYPES: ReadonlySet<string> = new Set([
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
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function requireUuid(value: unknown, field: string): string {
  if (!isUuid(value)) {
    throw new Error(`${field} must be a UUID`);
  }
  return value;
}

export function parseVisibility(
  value: unknown,
  matterId: string | null,
): DocumentVisibility {
  if (value === undefined || value === null) {
    return matterId ? 'matter' : 'private';
  }
  if (value === 'private' || value === 'matter' || value === 'firm') {
    if (value === 'matter' && !matterId) {
      throw new Error('visibility "matter" requires a matterId');
    }
    return value;
  }
  throw new Error('visibility must be private, matter or firm');
}

export function requireMimeType(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('mimeType is required');
  }
  const mimeType = value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (!DOCUMENT_MIME_TYPES.has(mimeType)) {
    throw new Error('mimeType is not allowed for legal documents');
  }
  return mimeType;
}

export function requireSize(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > DOCUMENT_MAX_BYTES
  ) {
    throw new Error(
      `sizeBytes must be a whole number between 1 and ${DOCUMENT_MAX_BYTES}`,
    );
  }
  return value;
}

/**
 * Keeps the display name exactly as the user typed it (minus control
 * characters), but uses a conservative storage segment. Any directory
 * separators in the input are discarded, never trusted as path structure.
 */
export function normalizeFileName(value: unknown): {
  displayName: string;
  storageName: string;
} {
  if (typeof value !== 'string') throw new Error('fileName is required');
  const displayName = value.trim();
  if (displayName.length === 0 || displayName.length > 255) {
    throw new Error('fileName must be between 1 and 255 characters');
  }
  if (/[\u0000-\u001f\u007f]/.test(displayName)) {
    throw new Error('fileName contains control characters');
  }

  const base = displayName.replace(/\\/g, '/').split('/').pop() ?? '';
  const storageName = base
    .replace(/[^\p{L}\p{N}._ ()\-&,'+]/gu, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!storageName || storageName === '.' || storageName === '..') {
    throw new Error('fileName is not a valid file name');
  }
  if (storageName.length > 180) {
    throw new Error('fileName is too long');
  }

  return { displayName, storageName };
}

export function documentStoragePath(
  firmId: string,
  matterId: string | null,
  documentId: string,
  storageName: string,
): string {
  return [firmId, matterId ?? 'firm', documentId, storageName].join('/');
}

/** Download URLs are intentionally short lived and clamped to a safe range. */
export function downloadTtlSeconds(): number {
  const raw = Deno.env.get('DOCUMENT_DOWNLOAD_TTL_SECONDS');
  if (!raw) return DEFAULT_DOWNLOAD_TTL_SECONDS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_DOWNLOAD_TTL_SECONDS;
  return Math.min(
    MAX_DOWNLOAD_TTL_SECONDS,
    Math.max(MIN_DOWNLOAD_TTL_SECONDS, parsed),
  );
}
