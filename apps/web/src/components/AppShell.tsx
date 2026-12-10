import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AppInfo, FirmPermission, UpdateStatus } from '@lexflow/shared';
import type { UpdaterState } from '../hooks/useUpdater';
import { useCreateFirm } from '../hooks/usePractice';
import { isDesktop } from '../lib/bridge';
import { messageForError } from '../lib/format';
import type { NavKey } from '../lib/nav';
import { useWorkspace } from '../lib/workspace';
import { BrandMark } from './BrandMark';
import { Dashboard } from './Dashboard';
import { Icon, type IconName } from './Icon';
import { BillingModule } from './modules/BillingModule';
import { CalendarModule } from './modules/CalendarModule';
import { ClientsModule } from './modules/ClientsModule';
import { DocumentsModule } from './modules/DocumentsModule';
import { MattersModule } from './modules/MattersModule';
import { SettingsModule } from './modules/SettingsModule';
import { TasksModule } from './modules/TasksModule';
import { TimeModule } from './modules/TimeModule';
import {
  Button,
  Card,
  ErrorNotice,
  Field,
  LoadingBlock,
  TextInput,
} from './ui';
import { FirmSwitcher, SubscriptionBanner } from './workspace';

const NAV: ReadonlyArray<{
  key: NavKey;
  label: string;
  icon: IconName;
  permissions?: FirmPermission[];
}> = [
  { key: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { key: 'matters', label: 'Matters', icon: 'matters' },
  { key: 'clients', label: 'Clients', icon: 'clients', permissions: ['clients.read'] },
  { key: 'time', label: 'Time', icon: 'time', permissions: ['time.read'] },
  { key: 'tasks', label: 'Tasks', icon: 'tasks' },
  { key: 'calendar', label: 'Calendar', icon: 'calendar', permissions: ['calendar.read'] },
  { key: 'documents', label: 'Documents', icon: 'documents' },
  {
    key: 'billing',
    label: 'Billing',
    icon: 'billing',
    permissions: ['billing.read', 'billing.read_assigned'],
  },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];

function platformLabel(platform: string): string {
  if (platform === 'darwin') return 'macOS';
  if (platform === 'win32') return 'Windows';
  if (platform === 'linux') return 'Linux';
  return platform;
}

function updateLabel(status: UpdateStatus | null): string {
  if (!status) return 'Update status unavailable';
  switch (status.state) {
    case 'idle':
      return 'Updates ready';
    case 'checking':
      return 'Checking for updates…';
    case 'available':
      return `Update ${status.version} available`;
    case 'not-available':
      return 'You are up to date';
    case 'downloading':
      return `Downloading ${status.percent}%`;
    case 'downloaded':
      return `Update ${status.version} ready`;
    case 'error':
      return 'Update check failed';
    case 'disabled':
      return 'Updates off (development)';
  }
}

function UpdateControl({ updater }: { updater: UpdaterState }) {
  if (!updater.available) {
    return <p className="text-[10px] text-ink-500">Browser session · updates disabled</p>;
  }

  const downloaded = updater.status?.state === 'downloaded';
  const checking = updater.busy || updater.status?.state === 'checking';

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-[10px] text-ink-500" title={updateLabel(updater.status)}>
        {updateLabel(updater.status)}
      </span>
      {downloaded ? (
        <button
          type="button"
          onClick={() => void updater.install()}
          className="shrink-0 rounded-md bg-brass-400 px-2 py-1 text-[10px] font-semibold text-ink-950 transition hover:bg-brass-300"
        >
          Restart
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void updater.check()}
          disabled={checking}
          aria-label="Check for updates"
          className="shrink-0 rounded-md border border-ink-700 p-1.5 text-ink-400 transition hover:border-ink-500 hover:text-ink-200 disabled:opacity-50"
        >
          <Icon name="refresh" className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
        </button>
      )}
    </div>
  );
}

export interface AppShellProps {
  appInfo: AppInfo | null;
  updater: UpdaterState;
  onSignOut: () => void;
}

export function AppShell({ appInfo, updater, onSignOut }: AppShellProps) {
  const { can, email, firm, firmId, loading, error, permissions, refresh } = useWorkspace();
  const [active, setActive] = useState<NavKey>(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/billing/')) {
      return 'billing';
    }
    return 'dashboard';
  });
  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);
  const desktop = isDesktop();
  const initial = email.trim().charAt(0).toUpperCase() || 'L';
  const today = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date());

  const visibleNav = useMemo(
    () =>
      loading || permissions.size === 0
        ? NAV
        : NAV.filter(
            (item) => !item.permissions || item.permissions.some((perm) => can(perm)),
          ),
    [loading, permissions, can],
  );

  useEffect(() => {
    if (!visibleNav.some((item) => item.key === active)) setActive('dashboard');
  }, [visibleNav, active]);

  const activeNav = visibleNav.find((item) => item.key === active) ?? visibleNav[0] ?? NAV[0];

  function openMatter(matterId: string | null): void {
    setSelectedMatterId(matterId);
    setActive('matters');
  }

  function renderModule() {
    if (!firmId) return <WorkspaceOnboarding />;

    switch (active) {
      case 'dashboard':
        return <Dashboard onNavigate={setActive} onOpenMatter={openMatter} />;
      case 'matters':
        return (
          <MattersModule selectedMatterId={selectedMatterId} onSelectMatter={setSelectedMatterId} />
        );
      case 'clients':
        return <ClientsModule onOpenMatter={openMatter} />;
      case 'time':
        return <TimeModule />;
      case 'tasks':
        return <TasksModule />;
      case 'calendar':
        return <CalendarModule />;
      case 'documents':
        return <DocumentsModule />;
      case 'billing':
        return <BillingModule />;
      case 'settings':
        return <SettingsModule />;
    }
  }

  return (
    <div className="flex h-full overflow-hidden">
      <aside className="flex w-64 shrink-0 flex-col border-r border-white/5 bg-ink-900">
        <div className="space-y-4 px-5 pt-6 pb-5">
          <BrandMark />
          {!loading && firm && <FirmSwitcher />}
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Primary">
          {visibleNav.map((item) => {
            const current = item.key === active;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActive(item.key)}
                aria-current={current ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] transition ${
                  current
                    ? 'bg-ink-800 text-ink-50 shadow-[inset_2px_0_0_0_var(--color-brass-400)]'
                    : 'text-ink-400 hover:bg-ink-850 hover:text-ink-200'
                }`}
              >
                <Icon
                  name={item.icon}
                  className={`h-4 w-4 ${current ? 'text-brass-400' : 'text-ink-500'}`}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-white/5 px-4 py-4">
          <div className="flex items-center gap-2 text-[10px] text-ink-400">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                desktop ? 'bg-sage-400' : 'bg-brass-400 animate-pulse-soft'
              }`}
            />
            {desktop ? 'Secure desktop bridge' : 'Browser session'}
          </div>

          <UpdateControl updater={updater} />

          <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-3">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink-200" title={email}>
                {email}
              </p>
              <p className="text-[10px] text-ink-500">
                {appInfo ? `v${appInfo.version} · ${platformLabel(appInfo.platform)}` : 'Web build'}
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="rounded-md p-1.5 text-ink-500 transition hover:bg-ink-800 hover:text-ink-200"
            >
              <Icon name="logout" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col bg-ink-950">
        <header className="flex h-[68px] shrink-0 items-center justify-between gap-4 border-b border-white/5 px-7">
          <div className="min-w-0">
            <p className="truncate text-[10px] uppercase tracking-[0.2em] text-ink-500">
              {firm?.name ?? 'Firm workspace'} · {today}
            </p>
            <h1 className="font-display text-xl text-ink-50">{activeNav.label}</h1>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-sage-400/20 bg-sage-400/[0.06] px-2.5 py-1 text-[10px] text-sage-400 sm:inline-flex">
              <Icon name="shield" className="h-3 w-3" />
              {desktop ? 'OS-encrypted session' : 'Web session'}
            </span>
            <div
              className="grid h-8 w-8 place-items-center rounded-full border border-ink-600 bg-ink-800 text-[11px] font-semibold text-brass-300"
              title={email}
            >
              {initial}
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-7 py-6">
          <div className="mx-auto max-w-6xl space-y-4">
            {error && <ErrorNotice message={error} onRetry={refresh} />}
            {!loading && firmId && (
              <SubscriptionBanner onManage={() => setActive('settings')} />
            )}

            {loading ? <LoadingBlock label="Loading your firm…" /> : renderModule()}
          </div>
        </div>
      </main>
    </div>
  );
}

function WorkspaceOnboarding() {
  const { loading } = useWorkspace();
  const createFirm = useCreateFirm();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('A firm name is required.');
      return;
    }
    try {
      await createFirm.mutateAsync({ name: name.trim() });
      setName('');
    } catch (caught) {
      setError(messageForError(caught));
    }
  }

  if (loading) return <LoadingBlock label="Loading your firm…" />;

  return (
    <Card className="mx-auto max-w-lg">
      <div className="space-y-4 p-6">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-brass-400">Workspace</p>
          <h2 className="mt-1 font-display text-2xl text-ink-50">Create your firm</h2>
          <p className="mt-2 text-xs leading-relaxed text-ink-400">
            You are signed in but not a member of a firm yet. Creating one makes you its owner
            through a database trigger; membership and permissions are granted server-side.
          </p>
        </div>

        {error && <ErrorNotice message={error} />}

        <form onSubmit={(event) => void submit(event)} className="space-y-3">
          <Field label="Firm name" htmlFor="new-firm-name" required>
            <TextInput
              id="new-firm-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Stone & Hale LLP"
              maxLength={200}
              required
            />
          </Field>
          <Button type="submit" disabled={createFirm.isPending}>
            {createFirm.isPending ? 'Creating…' : 'Create firm'}
          </Button>
        </form>
      </div>
    </Card>
  );
}
