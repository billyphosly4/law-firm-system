import { useEffect, useState } from 'react';
import type { UpdateStatus } from '@lexflow/shared';
import { getDesktopBridge } from '../lib/bridge';

export interface UpdaterState {
  available: boolean;
  status: UpdateStatus | null;
  busy: boolean;
  check: () => Promise<void>;
  install: () => Promise<void>;
}

export function useUpdater(): UpdaterState {
  const bridge = getDesktopBridge();
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;

    bridge.updates
      .getStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error: unknown) => {
        console.error('[updates] Could not read update status', error);
      });

    const unsubscribe = bridge.updates.onStatus((next) => setStatus(next));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bridge]);

  const check = async (): Promise<void> => {
    if (!bridge) return;
    setBusy(true);
    try {
      setStatus(await bridge.updates.check());
    } catch (error) {
      setStatus({
        state: 'error',
        message: error instanceof Error ? error.message : 'Update check failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const install = async (): Promise<void> => {
    if (!bridge) return;
    try {
      await bridge.updates.install();
    } catch (error) {
      setStatus({
        state: 'error',
        message: error instanceof Error ? error.message : 'Could not install the update.',
      });
    }
  };

  return { available: bridge !== null, status, busy, check, install };
}
