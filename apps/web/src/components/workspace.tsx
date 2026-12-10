import { useMemo } from 'react';
import { ROLE_LABELS, subscriptionBanner, type SubscriptionState } from '@lexflow/shared';
import { cn } from '../lib/format';
import { useWorkspace } from '../lib/workspace';
import { Icon } from './Icon';
import { Badge, Button } from './ui';

export function FirmSwitcher() {
  const { memberships, firm, role, setActiveFirm } = useWorkspace();

  const options = useMemo(
    () =>
      memberships.map((membership) => ({
        id: membership.firm_id,
        name: membership.firms?.name ?? 'Unnamed firm',
        slug: membership.firms?.slug ?? '',
        role: membership.roles?.key ?? null,
      })),
    [memberships],
  );

  if (!firm) {
    return (
      <div className="rounded-lg border border-brass-400/25 bg-brass-400/[0.06] px-3 py-2 text-[11px] text-brass-200">
        No active firm membership.
      </div>
    );
  }

  const roleLabel = role ? (ROLE_LABELS[role.key] ?? role.name) : 'Member';

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-950/70 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-brass-400/15 text-brass-300">
          <Icon name="building" className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold text-ink-100">{firm.name}</p>
          <p className="text-[10px] text-ink-500">{roleLabel}</p>
        </div>
        {options.length > 1 ? (
          <div className="relative">
            <select
              aria-label="Switch firm"
              value={firm.id}
              onChange={(event) => setActiveFirm(event.target.value)}
              className="max-w-[120px] cursor-pointer appearance-none rounded-md border border-ink-700 bg-ink-900 py-1 pr-6 pl-2 text-[10px] text-ink-200 focus:border-brass-400 focus:outline-none"
            >
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
            <Icon
              name="chevron"
              className="pointer-events-none absolute top-1/2 right-1.5 h-3 w-3 -translate-y-1/2 text-ink-500"
            />
          </div>
        ) : (
          <Badge tone="brass">Active</Badge>
        )}
      </div>
    </div>
  );
}

const TONE_STYLES = {
  info: 'border-sky-400/25 bg-sky-400/[0.07] text-sky-200',
  warning: 'border-brass-400/30 bg-brass-400/[0.08] text-brass-200',
  danger: 'border-red-500/30 bg-red-500/[0.08] text-red-200',
} as const;

const TONE_ICON = {
  info: 'shield',
  warning: 'warning',
  danger: 'warning',
} as const;

export function SubscriptionBanner({ onManage }: { onManage: () => void }) {
  const { subscription } = useWorkspace();
  const status: SubscriptionState | 'none' = subscription?.status ?? 'none';
  const banner = subscriptionBanner(status);

  if (status === 'active') return null;

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3',
        TONE_STYLES[banner.tone],
      )}
      role="status"
    >
      <Icon name={TONE_ICON[banner.tone]} className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">{banner.title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">{banner.message}</p>
      </div>
      {banner.ctaLabel && (
        <Button
          variant="secondary"
          onClick={onManage}
          className="border-current bg-transparent text-current hover:bg-white/5"
        >
          {banner.ctaLabel}
          <Icon name="arrow" className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}

export function UsageMeter({
  label,
  used,
  limit,
  format,
}: {
  label: string;
  used: number;
  limit: number | null;
  format: (value: number) => string;
}) {
  const percent = limit && limit > 0 ? Math.min((used / limit) * 100, 100) : null;
  return (
    <div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-ink-400">{label}</span>
        <span className="tabular-nums text-ink-200">
          {format(used)}
          {limit ? <span className="text-ink-500"> / {format(limit)}</span> : null}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
        <div
          className={cn(
            'h-full rounded-full',
            percent !== null && percent >= 90
              ? 'bg-red-400'
              : 'bg-gradient-to-r from-brass-500 to-brass-300',
          )}
          style={{ width: `${percent ?? 0}%` }}
        />
      </div>
    </div>
  );
}
