import { useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { AuthPanel } from './components/AuthPanel';
import { BrandMark } from './components/BrandMark';
import { DownloadPage } from './components/DownloadPage';
import { SetupNotice } from './components/SetupNotice';
import { useAppInfo } from './hooks/useAppInfo';
import { useSession } from './hooks/useSession';
import { useUpdater } from './hooks/useUpdater';
import { isSupabaseConfigured, supabaseConfigError } from './lib/supabase';
import { queryClient } from './lib/queryClient';
import { WorkspaceProvider } from './lib/workspace';

function BootScreen() {
  return (
    <div className="grid-glow flex h-full flex-col items-center justify-center gap-6">
      <BrandMark />
      <div className="flex items-center gap-2 text-xs text-ink-400">
        <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-brass-400" />
        Restoring encrypted session…
      </div>
    </div>
  );
}

function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return hash.replace(/^#\/?/, '');
}

export default function App() {
  const route = useHashRoute();
  const { session, loading, signOut } = useSession();
  const appInfo = useAppInfo();
  const updater = useUpdater();

  if (route === 'download') return <DownloadPage />;

  if (loading) return <BootScreen />;

  if (!session) {
    if (!isSupabaseConfigured) {
      return <SetupNotice message={supabaseConfigError ?? 'Supabase is not configured for this build.'} />;
    }
    return <AuthPanel />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceProvider session={session}>
        <AppShell appInfo={appInfo} updater={updater} onSignOut={() => void signOut()} />
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}
