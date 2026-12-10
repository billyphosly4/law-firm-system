import { useEffect, useState } from 'react';
import { useConflictCheck } from '../../hooks/usePractice';
import { Icon } from '../Icon';
import { Badge, Spinner, TextInput } from '../ui';

/**
 * Conflict indicator shared by the client directory and the new-matter form.
 * The search itself runs in a SECURITY DEFINER function gated on firm
 * membership + `clients.read`, so it can look across the whole firm without
 * exposing rows the caller could not normally open.
 */
export function ConflictCheckPanel({
  initialNeedle = '',
  autoFocus = false,
  onSelectClient,
}: {
  initialNeedle?: string;
  autoFocus?: boolean;
  onSelectClient?: (clientId: string) => void;
}) {
  const [needle, setNeedle] = useState(initialNeedle);

  useEffect(() => {
    setNeedle(initialNeedle);
  }, [initialNeedle]);

  const term = needle.trim();
  const { data, isFetching, error } = useConflictCheck(term);
  const results = data ?? [];

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/60 p-3.5">
      <div className="flex items-center gap-2">
        <Icon name="search" className="h-3.5 w-3.5 text-ink-500" />
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-400">
          Conflict check
        </p>
        {isFetching && <Spinner className="h-3 w-3" />}
      </div>

      <div className="mt-2">
        <TextInput
          autoFocus={autoFocus}
          value={needle}
          onChange={(event) => setNeedle(event.target.value)}
          placeholder="Search clients, emails, matters or reference numbers"
        />
      </div>

      <div className="mt-2.5">
        {term.length > 0 && term.length < 2 && (
          <p className="text-[10px] text-ink-500">Type at least two characters.</p>
        )}

        {term.length >= 2 && !isFetching && !error && results.length === 0 && (
          <div className="flex items-center gap-2 text-[11px] text-sage-400">
            <Icon name="check" className="h-3.5 w-3.5" />
            No matching clients or matters in this firm.
          </div>
        )}

        {error && (
          <p className="text-[11px] text-red-300">
            Conflict search failed: {error.message}
          </p>
        )}

        {results.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] text-brass-300">
              <Icon name="warning" className="h-3.5 w-3.5" />
              {results.length} possible {results.length === 1 ? 'match' : 'matches'} — review
              before opening the matter.
            </div>
            <ul className="max-h-44 space-y-1 overflow-y-auto">
              {results.map((row) => (
                <li
                  key={`${row.clientId}-${row.matterId ?? 'none'}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-ink-700 bg-ink-900 px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectClient?.(row.clientId)}
                    className="min-w-0 flex-1 text-left"
                    disabled={!onSelectClient}
                  >
                    <p className="truncate text-[11px] font-medium text-ink-200">
                      {row.clientName}
                    </p>
                    <p className="truncate text-[10px] text-ink-500">
                      {row.matterNumber ? `${row.matterNumber} · ` : ''}
                      {row.matterTitle ?? 'No open matter'}
                      {row.matterStatus ? ` · ${row.matterStatus}` : ''}
                    </p>
                  </button>
                  <Badge tone={row.matterId ? 'warning' : 'neutral'}>
                    {row.clientKind === 'company' ? 'Company' : 'Individual'}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
        {term.length === 0 && (
          <p className="text-[10px] leading-relaxed text-ink-500">
            Runs against the full firm directory, not only matters you can open. Results are a
            screening aid, not a legal conflict opinion.
          </p>
        )}
      </div>
    </div>
  );
}
