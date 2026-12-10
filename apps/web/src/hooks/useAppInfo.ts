import { useEffect, useState } from 'react';
import type { AppInfo } from '@lexflow/shared';
import { getDesktopBridge } from '../lib/bridge';

export function useAppInfo(): AppInfo | null {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;
    let cancelled = false;

    bridge.app
      .getInfo()
      .then((info) => {
        if (!cancelled) setAppInfo(info);
      })
      .catch((error: unknown) => {
        console.error('[app-info] Could not read app info', error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return appInfo;
}
