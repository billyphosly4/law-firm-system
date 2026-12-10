import { useRef, useState } from 'react';
import {
  DOCUMENT_ACCEPT_ATTRIBUTE,
  DOCUMENT_MAX_BYTES,
  type DocumentVisibility,
} from '@lexflow/shared';
import { useDeleteDocument, useDocuments, useUploadDocument } from '../../hooks/usePractice';
import { fetchDocumentBlob } from '../../lib/documents';
import { formatDateTime, humanFileSize, messageForError } from '../../lib/format';
import { useWorkspace } from '../../lib/workspace';
import { Icon } from '../Icon';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  IconButton,
  LoadingBlock,
  SectionHeader,
  Select,
  Spinner,
  TextInput,
} from '../ui';

const VISIBILITY_LABELS: Record<DocumentVisibility, string> = {
  private: 'Private',
  matter: 'Matter only',
  firm: 'Firm-wide',
};

export function DocumentPanel({
  matterId,
  title = 'Documents',
  description = 'Files are stored in the private legal-documents bucket. Bytes never pass through the app server.',
}: {
  matterId?: string | null;
  title?: string;
  description?: string;
}) {
  const { can, subscription, firmId } = useWorkspace();
  const [search, setSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<DocumentVisibility | 'all'>('all');
  const documentsQuery = useDocuments(
    matterId === undefined
      ? {
          search,
          visibility: visibilityFilter === 'all' ? null : visibilityFilter,
        }
      : {
          matterId,
          search,
          visibility: visibilityFilter === 'all' ? null : visibilityFilter,
        },
  );
  const upload = useUploadDocument();
  const remove = useDeleteDocument();
  const fileInput = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState<DocumentVisibility>(
    matterId === undefined || matterId === null ? 'private' : 'matter',
  );
  const [inputKey, setInputKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const documents = documentsQuery.data ?? [];
  const canUpload = can('documents.upload');
  const canManage = can('documents.manage');
  const entitled = Boolean(subscription?.entitled && subscription.features.documents);
  const storageLimit = subscription?.limits.storageBytes ?? null;
  const storageUsed = subscription?.usage.storageBytes ?? 0;
  const storageFull = storageLimit !== null && storageUsed >= storageLimit;

  const visibilityOptions: DocumentVisibility[] =
    matterId === undefined || matterId === null
      ? can('documents.read_all')
        ? ['private', 'firm']
        : ['private']
      : can('documents.read_all')
        ? ['matter', 'private', 'firm']
        : ['matter', 'private'];

  async function submitUpload(): Promise<void> {
    setError(null);
    if (!file) {
      setError('Choose a file first.');
      return;
    }
    if (!entitled) {
      setError('An active plan with document storage is required.');
      return;
    }
    if (!firmId) {
      setError('No active firm.');
      return;
    }
    try {
      await upload.mutateAsync({
        firmId,
        matterId: matterId === undefined ? null : matterId,
        visibility,
        file,
      });
      setFile(null);
      setInputKey((key) => key + 1);
      if (fileInput.current) fileInput.current.value = '';
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  async function download(documentId: string, fileName: string): Promise<void> {
    setError(null);
    setDownloadingId(documentId);
    try {
      const blob = await fetchDocumentBlob(documentId);
      const url = URL.createObjectURL(blob.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = blob.fileName || fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(messageForError(caught));
    } finally {
      setDownloadingId(null);
    }
  }

  function deleteDocument(documentId: string, fileName: string): void {
    if (
      !window.confirm(
        `Delete “${fileName}” from private storage and remove its metadata record?`,
      )
    ) {
      return;
    }
    remove.mutate(documentId);
  }

  return (
    <Card>
      <SectionHeader
        eyebrow="Secure storage"
        title={title}
        description={description}
        actions={
          <div className="flex items-center gap-2">
            {subscription && (
              <Badge tone={entitled ? 'success' : 'danger'}>
                {entitled ? 'Storage entitled' : 'Plan required'}
              </Badge>
            )}
            <Badge tone="neutral">{documents.length}</Badge>
          </div>
        }
      />

      {(canUpload || storageLimit !== null) && (
        <div className="border-b border-white/5 px-5 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <label className="block text-[10px] uppercase tracking-[0.14em] text-ink-500">
                Upload
              </label>
              <input
                key={inputKey}
                ref={fileInput}
                type="file"
                accept={DOCUMENT_ACCEPT_ATTRIBUTE}
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                className="mt-1 block w-full cursor-pointer rounded-lg border border-ink-700 bg-ink-950 px-2.5 py-1.5 text-[11px] text-ink-300 file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-ink-800 file:px-2 file:py-1 file:text-[11px] file:text-ink-200"
              />
            </div>
            <div className="w-36">
              <label className="block text-[10px] uppercase tracking-[0.14em] text-ink-500">
                Visibility
              </label>
              <Select
                value={visibility}
                onChange={(event) => setVisibility(event.target.value as DocumentVisibility)}
                className="mt-1"
              >
                {visibilityOptions.map((option) => (
                  <option key={option} value={option}>
                    {VISIBILITY_LABELS[option]}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              onClick={() => void submitUpload()}
              disabled={
                upload.isPending || !file || !canUpload || !entitled || storageFull
              }
              title={
                !canUpload
                  ? 'Your role cannot upload documents'
                  : !entitled
                    ? 'An active plan with documents is required'
                    : storageFull
                      ? 'Storage limit reached'
                      : undefined
              }
            >
              {upload.isPending ? <Spinner className="h-3 w-3" /> : <Icon name="upload" className="h-3.5 w-3.5" />}
              {upload.isPending ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10px] text-ink-500">
            <span>Max {humanFileSize(DOCUMENT_MAX_BYTES)} per file.</span>
            <span>
              Storage used {humanFileSize(storageUsed)}
              {storageLimit !== null ? ` of ${humanFileSize(storageLimit)}` : ''}.
            </span>
          </div>
          {error && (
            <div className="mt-2">
              <ErrorNotice message={error} />
            </div>
          )}
        </div>
      )}

      <div className="grid gap-2 border-b border-white/5 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_160px]">
        <label className="relative">
          <span className="sr-only">Search documents</span>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-500"
          />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search file name"
            className="pl-8"
          />
        </label>
        <Select
          aria-label="Filter by document visibility"
          value={visibilityFilter}
          onChange={(event) =>
            setVisibilityFilter(event.target.value as DocumentVisibility | 'all')
          }
        >
          <option value="all">All visibility</option>
          <option value="matter">Matter only</option>
          <option value="firm">Firm-wide</option>
          <option value="private">Private</option>
        </Select>
      </div>

      {documentsQuery.isPending ? (
        <LoadingBlock label="Loading documents…" />
      ) : documentsQuery.error ? (
        <div className="p-5">
          <ErrorNotice
            message={messageForError(documentsQuery.error)}
            onRetry={() => void documentsQuery.refetch()}
          />
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon="documents"
          title="No documents yet"
          message="Upload a PDF, Word document, spreadsheet or image. Each file is scoped to the firm and optionally a matter."
        />
      ) : (
        <ul className="divide-y divide-white/5">
          {documents.map((document) => (
            <li key={document.id} className="flex items-center gap-3 px-5 py-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-ink-700 bg-ink-950 text-brass-300">
                <Icon name="documents" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-ink-100">{document.file_name}</p>
                <p className="truncate text-[10px] text-ink-500">
                  {document.matters?.matter_number
                    ? `${document.matters.matter_number} · `
                    : 'Firm document · '}
                  {humanFileSize(document.size_bytes)} · {formatDateTime(document.created_at)}
                </p>
              </div>
              <Badge
                tone={
                  document.visibility === 'firm'
                    ? 'brass'
                    : document.visibility === 'matter'
                      ? 'neutral'
                      : 'warning'
                }
              >
                {VISIBILITY_LABELS[document.visibility]}
              </Badge>
              {downloadingId === document.id ? (
                <Spinner className="h-3.5 w-3.5" />
              ) : (
                <IconButton
                  name="download"
                  label={`Download ${document.file_name}`}
                  onClick={() => void download(document.id, document.file_name)}
                />
              )}
              {canManage && (
                <IconButton
                  name="trash"
                  label={`Delete ${document.file_name}`}
                  onClick={() => deleteDocument(document.id, document.file_name)}
                  className="hover:text-red-300"
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {remove.error && (
        <div className="border-t border-white/5 p-4">
          <ErrorNotice message={messageForError(remove.error)} />
        </div>
      )}
    </Card>
  );
}
