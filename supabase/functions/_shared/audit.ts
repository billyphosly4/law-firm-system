import { createAdminClient } from './supabase.ts';

/**
 * Append-only, non-sensitive audit trail.
 *
 * This uses the service-role client because most roles do not hold
 * `audit.write`; the caller must already have been authorized by the function
 * before this is invoked. Never pass tokens, signed URLs, file names, storage
 * paths or file contents here.
 */
export interface DocumentAuditEntry {
  firmId: string;
  actorId: string;
  action: 'document.download_url_issued' | 'document.upload_url_issued';
  documentId: string;
  metadata: Record<string, unknown>;
}

export async function writeDocumentAudit(entry: DocumentAuditEntry): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from('audit_logs').insert({
      firm_id: entry.firmId,
      actor_id: entry.actorId,
      action: entry.action,
      entity_type: 'document',
      entity_id: entry.documentId,
      metadata: entry.metadata,
    });

    if (error) {
      // Do not echo row data: it can contain tenant identifiers.
      console.error('[audit] document audit insert failed', {
        action: entry.action,
        code: error.code,
      });
    }
  } catch (error) {
    console.error('[audit] document audit threw', {
      action: entry.action,
      name: error instanceof Error ? error.name : 'unknown',
    });
  }
}
